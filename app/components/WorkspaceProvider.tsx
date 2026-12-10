"use client";

// 작업 공간 상태 관리 (WorkspaceProvider)
// 파일 목록 · 칸 목록 · 프로필 · 체험 모드 · 모달 상태
// 클라이언트 IndexedDB에 파일·필드 저장 → 새로고침 후에도 작업 유지
import { createContext, useContext, useState, useCallback, useRef, useEffect, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import type { WorkFile, FormField, ProfileItem, FileFormat, FileStage, ProfileType, FieldValueType, TargetKind, ParsedDoc } from '../lib/types';
import { loadProfile, saveProfile, addToProfile } from '../lib/profile/ops';
import { newFieldId as newValueId } from '../lib/fields/extract';
import { putImage } from '../lib/client/images';
import { extractFormat } from '../lib/document';
import { processFile, readStructure } from '../lib/client/upload';
import { saveFile, loadAllFiles, loadFile, deleteFile as idbDeleteFile, saveFields as idbSaveFields, loadFields as idbLoadFields, StoredFile } from '../lib/client/storage';

// ── 파일 업로드 신호 ──────────────────────────────────────
export interface FileUpload {
  file: File;
  format: FileFormat;
  warned: boolean; // 경고창 확인 여부
}

// ── 모달 상태 ────────────────────────────────────────────
export type ModalKind = 'upload-warning' | 'download-warning' | 'left-confirm' | 'image-upload' | null;

export interface DownloadWarningData {
  unresolvedCount: number;
  fileId: string;
  fieldNames: string[]; // 최대 5개
  isEmpty?: boolean; // 빈양식(원본 데이터 없음)인 경우 true
}

// ── 업로드 대기열 (경고창 확인 후 업로드 시작 전) ──────────
export interface PendingUpload {
  file: File;
  format: FileFormat;
  fileId?: string;
}

// ── 체험 프로필 (메모리 전용) ─────────────────────────────
export interface DemoProfile {
  items: ProfileItem[];
  imageIds: string[]; // 메모리 이미지 ID
}

// ── 컨텍스트 ─────────────────────────────────────────────
interface WorkspaceContextValue {
  // 파일
  files: WorkFile[];
  activeFileId: string | null;
  setActiveFileId: (id: string | null) => void;
  addFiles: (uploads: FileUpload[]) => string[];
  updateFile: (id: string, patch: Partial<WorkFile>) => void;
  removeFile: (id: string) => void;
  isStorageLoading: boolean;

  // 칸
  fields: FormField[];
  setFields: (fields: FormField[] | ((prev: FormField[]) => FormField[])) => void;
  updateField: (id: string, patch: Partial<FormField>) => void;
  excludeField: (id: string) => void;
  restoreField: (id: string, field: FormField) => void;
  addField: (fileId: string, cellId: string, name: string, valueType: FieldValueType, kind?: TargetKind, labelText?: string) => Promise<void>;

  // 프로필
  profile: ProfileItem[];
  saveProfileState: () => void;
  addProfileValue: (input: Parameters<typeof addToProfile>[1]) => { key: string; valueId: string };

  // 체험 모드
  demoMode: boolean;
  demoProfile: DemoProfile | null;
  enterDemoMode: () => void;
  exitDemoMode: () => void;

  // 모달
  modal: ModalKind;
  modalData: DownloadWarningData | null;
  openModal: (kind: ModalKind, data?: DownloadWarningData) => void;
  closeModal: () => void;

  // 다운로드 확인 콜백 저장-setter (경고 모달에서 확인 시 사용)
  setOnDownloadConfirm: (cb: (() => void) | null) => void;
  // 모달 확인 시 실제 다운로드를 트리거하는 콜백
  triggerDownload: () => void;

  // 업로드 대기열
  pendingUploads: PendingUpload[];
  setPendingUploads: (uploads: PendingUpload[]) => void;
  clearPendingUploads: () => void;

  // 처리 중 표시
  processingFileId: string | null;
  setProcessingFileId: (id: string | null) => void;
  isUploading: boolean;
  setIsUploading: (v: boolean) => void;

  // 칸 선택
  selectedFieldId: string | null;
  setSelectedFieldId: (id: string | null) => void;

  // 셀 선택 모드 (이미지 배치용 셀 지정)
  selectingCellMode: boolean;
  selectedCellId: string | null;
  setSelectingCellMode: (v: boolean) => void;
  setSelectedCellId: (id: string | null) => void;

  // 파일 처리
  processUploads: (pendingFromCaller?: PendingUpload[]) => Promise<void>;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  // 파일
  const [files, setFiles] = useState<WorkFile[]>([]);
  const [activeFileId, setActiveFileId] = useState<string | null>(null);
  const [isStorageLoading, setIsStorageLoading] = useState(true);

  const addFiles = useCallback((uploads: FileUpload[]): string[] => {
    console.log('[addFiles] called, count:', uploads.length);
    const incoming = uploads.map((u) => ({
      id: newValueId(),
      name: u.file.name,
      format: u.format,
      stage: 'converting' as FileStage,
      startedAt: Date.now(),
      fields: [] as FormField[],
      downloaded: false,
    }));
    const ids = incoming.map((i) => i.id);
    // 새 파일을 앞에 추가 (startedAt 내림차순 정렬 효과)
    setFiles((prev) => {
      const combined = [...incoming, ...prev];
      if (combined.length > 5) {
        return combined.slice(0, 5);
      }
      return combined;
    });
    console.log('[addFiles] setFiles done');
    const first = incoming[0];
    if (first) setActiveFileId(first.id);
    console.log('[addFiles] done, ids:', ids);
    return ids;
  }, []);

  const updateFile = useCallback((id: string, patch: Partial<WorkFile>) => {
    setFiles((prev) => {
      const next = prev.map((f) => (f.id === id ? { ...f, ...patch } : f));
      // 파일명 변경 시 IndexedDB 업데이트
      const updated = next.find((f) => f.id === id);
      if (updated && patch.name) {
        loadFile(id).then((stored) => {
          if (stored) {
            saveFile({
              ...stored,
              name: patch.name!,
              updatedAt: Date.now(),
              stage: updated.stage,
              error: updated.error,
            }).catch((e) => console.error('[IndexedDB updateFile name] error:', e));
          }
        });
      }
      return next;
    });
  }, []);

  const removeFile = useCallback((id: string) => {
    setFiles((prev) => {
      const next = prev.filter((f) => f.id !== id);
      if (activeFileId === id) {
        const remaining = next.filter((f) => f.stage === 'ready');
        setActiveFileId(remaining.length ? remaining[0].id : null);
      }
      // IndexedDB에서 삭제
      idbDeleteFile(id).catch((e) => console.error('[IndexedDB removeFile] error:', e));
      return next;
    });
  }, [activeFileId]);

  // 칸
  const [fields, setFields] = useState<FormField[]>([]);

  const updateField = useCallback((id: string, patch: Partial<FormField>) => {
    setFields((prev) => {
      const next = prev.map((f) => (f.id === id ? { ...f, ...patch } : f));
      // IndexedDB에 필드 저장 (activeFileId 기준)
      const targetFileId = activeFileId;
      if (targetFileId) {
        idbSaveFields(targetFileId, JSON.stringify(next)).catch((e) => console.error('[IndexedDB updateField save] error:', e));
      }
      return next;
    });
  }, [activeFileId]);

  const excludeField = useCallback((id: string) => {
    setFields((prev) => prev.map((f) => (f.id === id ? { ...f, excluded: true, value: undefined } : f)));
  }, []);

  const restoreField = useCallback((id: string, field: FormField) => {
    setFields((prev) =>
      prev.map((f) => (f.id === id ? { ...field, excluded: false } : f))
    );
  }, []);

  // 칸 추가 (셀에 새 폼필드 생성)
  const addField = useCallback((fileId: string, cellId: string, name: string, valueType: FieldValueType, kind?: TargetKind, labelText?: string) => {
    // 같은 셀에 같은 종류, 같은 라벨이면 추가하지 않음
    const existing = fields.find((f) =>
      f.target?.id === cellId &&
      f.target?.kind === (kind || 'cell') &&
      f.target?.labelText === (labelText || undefined) &&
      !f.excluded
    );
    if (existing) {
      console.warn('[addField] 이미 같은 칸이 있는 셀:', cellId, '-> 기존 필드:', existing.id);
      return Promise.resolve();
    }
    const finalId = `${cellId}_user_${Date.now()}`;
    const field: FormField = {
      id: finalId,
      name,
      valueType,
      target: { kind: kind || 'cell', id: cellId, labelText: labelText || undefined },
      status: 'manual',
      value: undefined,
      candidates: [],
      excluded: false,
    };
    setFields((prev) => [...prev, field]);
    setFiles((prev) =>
      prev.map((f) => {
        if (f.id === fileId) {
          return { ...f, fields: [...(f.fields || []), field] };
        }
        return f;
      })
    );
    return Promise.resolve();
  }, [fields]);

  // 프로필
  const [profile, setProfile] = useState<ProfileItem[]>(() => loadProfile());
  const saveProfileState = useCallback(() => {
    saveProfile(profile);
  }, [profile]);

  const addProfileValue = useCallback((input: Parameters<typeof addToProfile>[1]) => {
    const result = addToProfile(profile, input);
    setProfile(result.profile);
    saveProfile(result.profile);
    return { key: result.key, valueId: result.valueId };
  }, [profile]);

  // 체험 모드
  const [demoMode, setDemoMode] = useState(false);
  const [demoProfile, setDemoProfile] = useState<DemoProfile | null>(null);
  const demoRunning = useRef(false);
  const originalProfileRef = useRef<ProfileItem[]>([]);

  const enterDemoMode = useCallback(async () => {
    if (demoRunning.current || demoMode) return;
    demoRunning.current = true;
    originalProfileRef.current = profile;
    try {
      setDemoMode(true);

      // 1. 데모 프로필 로드
    const profileResp = await fetch('/demo/profile.json');
    if (!profileResp.ok) throw new Error('데모 프로필을 불러오지 못했어요.');
    const demoData = await profileResp.json() as {
      profile: Array<{ key: string; type: 'text' | 'image'; values: Array<{ id: string; text?: string; image?: string }> }>;
      files: string[];
    };

    // 2. 프로필 아이템 변환
    const items: ProfileItem[] = demoData.profile.map((p) => ({
      key: p.key,
      type: p.type,
      values: p.values.map((v) => ({
        id: v.id,
        text: v.text,
        imageId: p.type === 'image' ? v.id : undefined,
      })),
      updatedAt: new Date().toISOString(),
    }));

    // 3. 이미지 메모리 로드 (IndexedDB에 저장하지 않음)
    // 데모 원본 데이터의 values에서 image URL 접근 (ProfileValue에는 image 필드 없음)
    const demoRawItems = demoData.profile as Array<{ key: string; type: 'text' | 'image'; values: Array<{ id: string; text?: string; image?: string }> }>;
    const imageIds: string[] = [];
    for (const p of demoRawItems) {
      if (p.type === 'image') {
        for (const v of p.values) {
          if (v.image) {
            const imgResp = await fetch(v.image);
            if (imgResp.ok) {
              const blob = await imgResp.blob();
              const img = await putImage(blob, true, v.id);
              imageIds.push(img.id);
            }
          }
        }
      }
    }

    // 4. 데모 프로필 설정 (메모리 전용)
    setDemoProfile({ items, imageIds });
    setProfile(items);

    // 5. 데모 파일 pendingUploads 설정
    const fileUrls = demoData.files as string[];
    const mockFiles: File[] = [];
    for (const url of fileUrls) {
      const resp = await fetch(url);
      if (resp.ok) {
        const blob = await resp.blob();
        const file = new File([blob], url.split('/').pop() || 'demo.hwpx', { type: 'application/hwp+zip' });
        mockFiles.push(file);
      } else {
        console.warn(`[enterDemoMode] 데모 파일 불러오기 실패: ${url} (상태: ${resp.status})`);
      }
    }

    const pending: PendingUpload[] = mockFiles.map((file) => ({
      file,
      format: extractFormat(file.name),
    }));
    setPendingUploads(pending);

    // 6. 작업 파일로 추가 (사용자 업로드와 동일한 패턴)
    const uploads = pending.map((u) => ({ file: u.file, format: u.format, warned: false }));
    const fileIds = addFiles(uploads);
    console.log('[enterDemoMode] addFiles done, ids:', fileIds);
    try {
      setPendingUploads(pending.map((p, i) => ({ ...p, fileId: fileIds[i] })));
      console.log('[enterDemoMode] setPendingUploads2 done');
    } catch (e) {
      console.log('[enterDemoMode] setPendingUploads2 ERROR:', e);
      throw e;
    }
    } finally {
      demoRunning.current = false;
    }
  }, []);
  // 디버그용: 윈도우 노출 (추후 제거)
  useEffect(() => {
    console.log('[WorkspaceProvider] exposing __enterDemoMode');
    (window as any).__enterDemoMode = enterDemoMode;
    console.log('[WorkspaceProvider] exposed, type:', typeof (window as any).__enterDemoMode);
  }, [enterDemoMode]);

  const exitDemoMode = useCallback(() => {
    setDemoMode(false);
    setDemoProfile(null);
    setProfile(originalProfileRef.current);
  }, []);

  // 모달
  const [modal, setModal] = useState<ModalKind>(null);
  const [modalData, setModalData] = useState<DownloadWarningData | null>(null);

  const openModal = useCallback((kind: ModalKind, data?: DownloadWarningData) => {
    setModal(kind);
    setModalData(data || null);
  }, []);

  const closeModal = useCallback(() => {
    setModal(null);
    setModalData(null);
  }, []);

  // 다운로드 확인 콜백 (useRef로 저장 — setState는 함수를 업데이터로 간주해 즉시 호출하므로)
  const onDownloadConfirmRef = useRef<(() => void) | null>(null);
  const setOnDownloadConfirm = useCallback((cb: (() => void) | null) => {
    onDownloadConfirmRef.current = cb;
  }, []);
  const triggerDownload = useCallback(() => {
    const cb = onDownloadConfirmRef.current;
    if (cb) {
      onDownloadConfirmRef.current = null;
      cb();
    }
  }, []);

  // 업로드 대기열
  const [pendingUploads, setPendingUploads] = useState<PendingUpload[]>([]);
  const clearPendingUploads = useCallback(() => setPendingUploads([]), []);

  // 처리 중
  const [processingFileId, setProcessingFileId] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);

  // 칸 선택
  const [selectedFieldId, setSelectedFieldId] = useState<string | null>(null);

  // 셀 선택 모드 (이미지 배치용 셀 지정)
  const [selectingCellMode, setSelectingCellMode] = useState(false);
  const [selectedCellId, setSelectedCellId] = useState<string | null>(null);

  // ── IndexedDB 초기 로드 (새로고침 후 복원) ──────────────────
  useEffect(() => {
    const loadFromStorage = async () => {
      console.log('[IndexedDB load] 시작');
      try {
        const storedFiles = await loadAllFiles();
        console.log('[IndexedDB load] 저장된 파일 수:', storedFiles.length);
        if (storedFiles.length === 0) {
          setIsStorageLoading(false);
          return;
        }

        // 파일 복원 (data ArrayBuffer 변환 + 문서 파싱)
        const restored: WorkFile[] = [];
        for (const sf of storedFiles) {
          let data: ArrayBuffer | undefined;
          let doc: ParsedDoc | undefined;
          if (sf.data) {
            data = await sf.data.arrayBuffer();
            // 문서 파싱 (HWPX만 지원)
            if (sf.format === 'hwpx' && data) {
              try {
                doc = await readStructure(data);
              } catch (e) {
                console.log('[IndexedDB load] 문서 파싱 실패:', sf.name, e);
              }
            }
          }
          restored.push({
            id: sf.id,
            name: sf.name,
            format: sf.format,
            stage: sf.stage as FileStage,
            error: sf.error,
            data,
            doc,
            fields: [],
            downloaded: false,
            startedAt: sf.uploadedAt,
          });
        }

        console.log('[IndexedDB load] 복원된 파일:', restored.map(f => f.name).join(', '));
        setFiles(restored);

        // 첫 파일 활성화, 필드 로드
        if (restored.length > 0) {
          const firstId = restored[0].id;
          setActiveFileId(firstId);

          const fieldData = await idbLoadFields(firstId);
          if (fieldData) {
            try {
              const fields = JSON.parse(fieldData) as FormField[];
              console.log('[IndexedDB load] 필드 복원:', fields.length, '개');
              setFields(fields);
              setFiles((prev) =>
                prev.map((f) =>
                  f.id === firstId ? { ...f, fields } : f
                )
              );
            } catch {
              console.log('[IndexedDB load] 필드 직렬화 오류, 무시');
            }
          }
        }
      } catch (e) {
        console.error('[IndexedDB load] error:', e);
      } finally {
        setIsStorageLoading(false);
        console.log('[IndexedDB load] 완료, isStorageLoading=false');
      }
    };
    loadFromStorage();
  }, []);

  // ── activeFileId 변경 시 필드 로드 ──────────────────────────
  useEffect(() => {
    if (!activeFileId) {
      setFields([]);
      return;
    }
    const loadFieldsForFile = async () => {
      console.log('[Field load] activeFileId 변경:', activeFileId);
      const fieldData = await idbLoadFields(activeFileId);
      if (fieldData) {
        try {
          const fields = JSON.parse(fieldData) as FormField[];
          console.log('[Field load] 필드 로드 완료:', fields.length, '개');
          setFields(fields);
          setFiles((prev) =>
            prev.map((f) =>
              f.id === activeFileId ? { ...f, fields } : f
            )
          );
        } catch {
          console.log('[Field load] 필드 직렬화 오류, 무시');
        }
      } else {
        console.log('[Field load] 저장된 필드 없음, 빈 배열로 설정');
        setFields([]);
      }
    };
    loadFieldsForFile();
  }, [activeFileId]);

  // ── 파일 처리 (경고창 없이 즉시 시작, 파일 탭에서 호출) ────
  const processUploads = useCallback(async (pendingFromCaller?: PendingUpload[]) => {
    console.log('[processUploads] start');
    // 호출자가 pending을 전달했으면 그걸 사용, 아니면 state에서 읽음
    const pending = pendingFromCaller ?? [...pendingUploads];
    if (pending.length === 0) return;
    // state도 비움 (호출자가 전달 안 했을 때만)
    if (!pendingFromCaller) {
      clearPendingUploads();
    }
    setIsUploading(true);

    const promises = pending.map((p) => {
      const fileId = p.fileId;
      if (!fileId) return Promise.resolve();
      return processFile(
        { file: p.file, format: p.format, warned: false },
        (stage, error) => updateFile(fileId, { stage, error }),
        profile,
      ).then(({ fields, data, doc }) => {
        const format = p.format === 'hwp' ? 'hwpx' : p.format;
        updateFile(fileId, { fields, data, doc, format });
        // WorkspaceProvider fields 상태에도 반영 (편집보기·칸목록 표시용)
        setFields(fields);

        // IndexedDB에 파일 저장 (data → Blob)
        if (data) {
          const mimeType =
            format === 'hwpx'
              ? 'application/hwp+zip'
              : format === 'pdf'
              ? 'application/pdf'
              : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
          const blob = new Blob([data], { type: mimeType });
          saveFile({
            id: fileId,
            name: p.file.name,
            format,
            data: blob,
            uploadedAt: Date.now(),
            updatedAt: Date.now(),
            stage: 'ready',
          }).catch((e) => console.error('[IndexedDB saveFile] error:', e));
        }

        // 필드 저장
        try {
          idbSaveFields(fileId, JSON.stringify(fields)).catch((e) => console.error('[IndexedDB saveFields] error:', e));
        } catch (e) {
          console.error('[IndexedDB saveFields] error:', e);
        }

        setFields(fields);
        setActiveFileId(fileId);
      });
    });

    await Promise.all(promises);
    setIsUploading(false);
    router.push('/work');
  }, [pendingUploads, clearPendingUploads, setIsUploading, updateFile, profile, setFields, setActiveFileId, router]);

  return (
    <WorkspaceContext.Provider
      value={{
        files,
        activeFileId,
        setActiveFileId,
        addFiles,
        updateFile,
        removeFile,
        isStorageLoading,
        fields,
        setFields,
        updateField,
        excludeField,
        restoreField,
        addField,
        profile,
        saveProfileState,
        addProfileValue,
        demoMode,
        demoProfile,
        enterDemoMode,
        exitDemoMode,
        modal,
        modalData,
        openModal,
        closeModal,
        pendingUploads,
        setPendingUploads,
        clearPendingUploads,
        setOnDownloadConfirm,
        triggerDownload,
        processingFileId,
        setProcessingFileId,
        isUploading,
        setIsUploading,
        selectedFieldId,
        setSelectedFieldId,
        selectingCellMode,
        setSelectingCellMode,
        selectedCellId,
        setSelectedCellId,
        processUploads,
      }}
    >
      {children}
    </WorkspaceContext.Provider>
  );
}

export function useWorkspace() {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) throw new Error('WorkspaceProvider 없이 useWorkspace 호출');
  return ctx;
}
