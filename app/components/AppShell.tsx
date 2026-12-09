"use client";

// AppShell: WorkspaceProvider · DesktopGate · LeaveGuard · Toast
import { useEffect, useRef, useState, useCallback, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { WorkspaceProvider } from './WorkspaceProvider';
import Modal from './Modal';
import { useWorkspace } from './WorkspaceProvider';
import { processFile } from '../lib/client/upload';
import { putImage, imageUrl } from '../lib/client/images';
import type { FormField, ParsedDoc } from '../lib/types';
import { saveFile, saveFields as idbSaveFields } from '../lib/client/storage';
import styles from './AppShell.module.css';
import { X } from 'lucide-react';

export default function AppShell({ children }: { children: ReactNode }) {
  return (
    <WorkspaceProvider>
      <ShellContent>{children}</ShellContent>
    </WorkspaceProvider>
  );
}

function ShellContent({ children }: { children: ReactNode }) {
  const router = useRouter();
  const {
    files,
    activeFileId,
    setActiveFileId,
    modal,
    modalData,
    closeModal,
    pendingUploads,
    clearPendingUploads,
    updateFile,
    profile,
    setOnDownloadConfirm,
    triggerDownload,
    demoMode,
    setIsUploading,
    setFields,
    fields,
  } = useWorkspace();

  // 데스크톱 전용 안내 (D-31)
  const isMobile = typeof window !== 'undefined' &&
    (window.innerWidth < 1280 || /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent));

  // 떠나기 확인 (D-30)
  useEffect(() => {
    const readyFiles = files.filter((f) => f.stage === 'ready');
    const hasActiveWork = activeFileId && files.some((f) => f.id === activeFileId && f.stage === 'ready');
    const completedAll = readyFiles.length > 0 && readyFiles.every((f) => f.downloaded);

    if (!hasActiveWork || completedAll) {
      return;
    }

    const handler = (e: BeforeUnloadEvent) => {
      if (modal !== 'left-confirm') {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [files, activeFileId, modal]);

  // ── 공통: pendingUploads 처리 함수 ──────────────────────────
  const processPendingUploads = useCallback(() => {
    console.log('[processPendingUploads] start, count:', pendingUploads.length);
    const uploads = [...pendingUploads];
    clearPendingUploads();
    console.log('[processPendingUploads] cleared, processing:', uploads.length);
    closeModal();
    setIsUploading(true);

    const processPromises = uploads.map((upload) => {
      const fileId = upload.fileId;
      if (!fileId) return Promise.resolve();
      return processFile(
        { file: upload.file, format: upload.format, warned: false },
        (stage, error) => updateFile(fileId, { stage, error }),
        profile,
      ).then(({ fields, data, doc }) => {
        // HWP→HWPX 변환되었으면 format 업데이트
        const format = upload.format === 'hwp' ? 'hwpx' : upload.format;
        updateFile(fileId, { fields, data, doc, format });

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
            name: upload.file.name,
            format,
            data: blob,
            uploadedAt: Date.now(),
            updatedAt: Date.now(),
            stage: 'ready',
          }).catch((e) => console.error('[IndexedDB saveFile] error:', e));
        } else {
          console.log('[IndexedDB] saveFile 건너뜀: data 없음, fileId=' + fileId);
        }

        // 필드 저장
        try {
          idbSaveFields(fileId, JSON.stringify(fields)).catch((e) => console.error('[IndexedDB saveFields] error:', e));
        } catch (e) {
          console.error('[IndexedDB saveFields] error:', e);
        }

        // 글로벌 필드 상태도 업데이트 (DocumentViewer에서 labelCellId 사용하도록)
        setFields(fields);
        setActiveFileId(fileId);
      });
    });

    Promise.all(processPromises)
      .then(() => {
        setIsUploading(false);
        router.push('/work');
      })
      .catch(() => {
        setIsUploading(false);
        router.push('/work');
      });
  }, [pendingUploads, clearPendingUploads, closeModal, updateFile, profile, setActiveFileId, router, setIsUploading]);

  // 데모 모드: 경고창 없이 자동 처리 시작 → 완료 후 /work로 이동
  useEffect(() => {
    console.log('[AppShell] useEffect, demoMode:', demoMode, 'pending.length:', pendingUploads.length);
    if (!demoMode || pendingUploads.length === 0) return;
    processPendingUploads();
  }, [demoMode, pendingUploads, processPendingUploads]);

  return (
    <div className={styles.shell}>
      {children}

      {/* 모달 렌더링 */}
      {modal === 'upload-warning' && (
        <UploadWarningModal
          fileCount={pendingUploads.length}
          onConfirm={() => {
            // 사용자 업로드: 공통 파이프라인 실행
            processPendingUploads();
          }}
          onCancel={closeModal}
        />
      )}

      {modal === 'download-warning' && modalData && (
        <DownloadWarningModal
          count={modalData.unresolvedCount}
          fieldNames={modalData.fieldNames}
          isEmpty={modalData.isEmpty}
          onConfirm={() => {
            closeModal();
            triggerDownload();
          }}
          onCancel={() => {
            closeModal();
            setOnDownloadConfirm(null);
          }}
        />
      )}

      {modal === 'image-upload' && (
        <ImageUploadModal
          onClose={closeModal}
        />
      )}

      {modal === 'left-confirm' && (
        <LeaveConfirmModal onConfirm={closeModal} onCancel={closeModal} />
      )}

      <Toast />
    </div>
  );
}

// ── 업로드 경고 모달 ───────────────────────────────────────
function UploadWarningModal({ fileCount, onConfirm, onCancel }: {
  fileCount: number;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Modal open={true} onClose={onCancel} title="빈 양식만 올려 주세요" size="sm">
      <p className="warn-text" style={{ margin: '0 0 12px', fontWeight: 500 }}>
        칸을 찾기 위해 양식 내용이 서버와 AI로 전송돼요.
      </p>
      <p>이미 개인정보를 적은 파일이라면 올리지 마세요.</p>
      <p style={{ marginTop: '12px', fontSize: '12px', color: 'var(--color-text-faint)' }}>
        올리는 파일: {fileCount}개
      </p>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '24px' }}>
        <button className="btn-secondary" onClick={onCancel} style={{
          padding: '10px 16px', background: '#fff', border: '1px solid var(--color-border)',
          borderRadius: '12px', fontSize: '14px', fontWeight: 500, color: 'var(--color-text-sub)',
          cursor: 'pointer'
        }}>
          취소
        </button>
        <button className="btn-primary" onClick={onConfirm} style={{
          padding: '10px 16px', background: 'var(--color-primary)', color: '#fff',
          border: 'none', borderRadius: '12px', fontSize: '14px', fontWeight: 600, cursor: 'pointer'
        }}>
          빈 양식이에요, 올릴게요
        </button>
      </div>
    </Modal>
  );
}

// ── 내려받기 경고 모달 ─────────────────────────────────────
function DownloadWarningModal({ count, fieldNames, onConfirm, onCancel, isEmpty }: {
  count: number;
  fieldNames: string[];
  onConfirm: () => void;
  onCancel: () => void;
  isEmpty?: boolean;
}) {
  return (
    <Modal open={true} onClose={onCancel} title={isEmpty ? "원본 데이터가 없어요" : "아직 확인하지 않은 칸이 있어요"} size="sm">
      {isEmpty ? (
        <p>원본 파일 데이터가 없어요. 그래도 내려받으시겠어요?</p>
      ) : (
        <p>
          <strong style={{ color: 'var(--color-manual-dot)' }}>{count}개</strong>의 칸이 아직 확인되지 않았어요.
          그래도 받을까요?
        </p>
      )}
      {!isEmpty && fieldNames.length > 0 && (
        <div style={{
          marginTop: '12px', padding: '8px 12px', background: 'var(--color-bg)',
          borderRadius: '8px', fontSize: '12px', color: 'var(--color-text-sub)'
        }}>
          {fieldNames.length > 5 ? (
            <>처음 5개: {fieldNames.slice(0, 5).join(', ')} 외 {fieldNames.length - 5}개</>
          ) : (
            fieldNames.join(', ')
          )}
        </div>
      )}
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '24px' }}>
        <button onClick={onCancel} style={{
          padding: '10px 16px', background: '#fff', border: '1px solid var(--color-border)',
          borderRadius: '12px', fontSize: '14px', fontWeight: 500, color: 'var(--color-text-sub)',
          cursor: 'pointer'
        }}>
          취소
        </button>
        <button onClick={onConfirm} style={{
          padding: '10px 16px', background: 'var(--color-primary)', color: '#fff',
          border: 'none', borderRadius: '12px', fontSize: '14px', fontWeight: 600, cursor: 'pointer'
        }}>
          그래도 받기
        </button>
      </div>
    </Modal>
  );
}

// ── 떠나기 확인 모달 ───────────────────────────────────────
function LeaveConfirmModal({ onConfirm, onCancel }: { onConfirm: () => void; onCancel: () => void }) {
  return (
    <Modal open={true} onClose={onCancel} title="작업을 떠날까요?" size="sm">
      <p style={{ margin: '0 0 12px', lineHeight: 1.6 }}>
        작업 중인 내용이 저장되지 않았어요.
        페이지를 떠나면 입력한 값이 사라져요.
      </p>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '24px' }}>
        <button onClick={onCancel} style={{
          padding: '10px 16px', background: '#fff', border: '1px solid var(--color-border)',
          borderRadius: '12px', fontSize: '14px', fontWeight: 500, color: 'var(--color-text-sub)',
          cursor: 'pointer'
        }}>
          계속 작업하기
        </button>
        <button onClick={onConfirm} style={{
          padding: '10px 16px', background: 'var(--color-primary)', color: '#fff',
          border: 'none', borderRadius: '12px', fontSize: '14px', fontWeight: 600, cursor: 'pointer'
        }}>
          페이지 떠나기
        </button>
      </div>
    </Modal>
  );
}

// ── 이미지 업로드 모달 ──────────────────────────────────────
// 단계: upload(이미지 선택·업로드) → select-cell(셀 선택) → 완료
function ImageUploadModal({ onClose }: { onClose: () => void }) {
  const { updateField, selectedFieldId, closeModal, addProfileValue, fields, setFields, updateFile, activeFileId, files, setSelectingCellMode, setSelectedCellId, selectingCellMode, setSelectedFieldId } = useWorkspace();
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [width, setWidth] = useState<number | null>(null);
  const [step, setStep] = useState<'upload' | 'select-cell' | 'choose-mode' | 'page-position'>('upload');
  const [uploadedImageId, setUploadedImageId] = useState<string | null>(null);
  const [imageUrls, setImageUrls] = useState<Record<string, string>>({});
  const [selectedCellIdState, setSelectedCellIdState] = useState<string | null>(null);
  const [docHtml, setDocHtml] = useState<string | null>(null);
  const [pageNum, setPageNum] = useState<string>('');
  const [pageX, setPageX] = useState<string>('');
  const [pageY, setPageY] = useState<string>('');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  // 업로드된 이미지 URL 로딩
  useEffect(() => {
    if (uploadedImageId && !imageUrls[uploadedImageId]) {
      imageUrl(uploadedImageId).then((url) => {
        if (url) setImageUrls((prev) => ({ ...prev, [uploadedImageId]: url }));
      });
    }
  }, [uploadedImageId, imageUrls]);

  // 셀 선택 또는 페이지 배치 단계: 문서 HTML 준비
  useEffect(() => {
    if (step !== 'select-cell' && step !== 'page-position') return;
    const active = files.find(f => f.id === activeFileId);
    if (!active?.doc) {
      setDocHtml(null);
      return;
    }
    const html = buildCellSelectionHtml(active.doc, fields);
    setDocHtml(html);
  }, [step, activeFileId, files, fields]);

  // selectingCellMode 연동: 모달이 셀 선택 단계일 때 활성화
  useEffect(() => {
    if (step === 'select-cell') {
      setSelectingCellMode(true);
      return () => setSelectingCellMode(false);
    }
  }, [step, setSelectingCellMode]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    setFile(f);
    const url = URL.createObjectURL(f);
    setPreview(url);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const f = e.dataTransfer.files[0];
    if (!f || !f.type.startsWith('image/')) return;
    setFile(f);
    const url = URL.createObjectURL(f);
    setPreview(url);
  };

  const handleUpload = async () => {
    if (!file) return;
    try {
      const img = await putImage(file, true, undefined, width ?? undefined);
      setUploadedImageId(img.id);
      if (selectedFieldId) {
        // 대상 셀에 다른 필드(이미지 외)가 있는지 확인 → 있으면 imageWidth: 80
        const field = fields.find(f => f.id === selectedFieldId);
        let imageWidth = undefined;
        if (field?.target?.id) {
          const hasOtherFields = fields.some(f =>
            f.target?.id === field.target.id &&
            f.valueType !== 'image' &&
            f.id !== selectedFieldId
          );
          if (hasOtherFields) {
            imageWidth = 80;
          }
        }
        // 기존 필드에 바로 적용 (셀 선택 생략)
        await updateField(selectedFieldId, { value: { imageId: img.id, imageWidth }, valueType: 'image' as const, status: 'manual' });
        const f = fields.find((f) => f.id === selectedFieldId);
        if (f) {
          addProfileValue({
            fieldName: f.name,
            suggestKey: f.suggestKey,
            type: 'image',
            imageId: img.id,
          });
        }
        if (preview) URL.revokeObjectURL(preview);
        onClose();
      } else {
        // 위치 선택 모드로 이동 (셀 선택 또는 페이지 직접 배치)
        setStep('choose-mode');
      }
    } catch (e) {
      console.error('handleUpload error:', e);
    }
  };

  const handleCellSelected = async (cellId: string) => {
    if (!uploadedImageId) return;
    setSelectedCellIdState(cellId);
    const imgId = uploadedImageId;

    // 셀에 다른 필드(이미지 외)가 있는지 확인 → 있으면 imageWidth: 80
    let imageWidth = undefined;
    const hasOtherFields = fields.some(f =>
      f.target?.id === cellId &&
      f.valueType !== 'image'
    );
    if (hasOtherFields) {
      imageWidth = 80;
    }

    if (selectedFieldId) {
      // 기존 필드 업데이트
      await updateField(selectedFieldId, {
        value: { imageId: imgId, imageWidth },
        valueType: 'image' as const,
        status: 'manual',
      });
      const field = fields.find((f) => f.id === selectedFieldId);
      if (field) {
        addProfileValue({
          fieldName: field.name,
          suggestKey: field.suggestKey,
          type: 'image',
          imageId: imgId,
        });
      }
    } else {
      // 새 필드 생성
      const newField: FormField = {
        id: 'manual-img--' + Date.now(),
        name: '이미지',
        valueType: 'image',
        value: { imageId: imgId, imageWidth },
        status: 'manual',
        target: { kind: 'cell', id: cellId },
        excluded: false,
        candidates: [],
      };
      setFields((prev) => [...prev, newField]);
      if (activeFileId) {
        const f = files.find((f) => f.id === activeFileId);
        if (f) {
          updateFile(activeFileId, {
            fields: [...(f.fields || []), newField],
          });
        }
      }
    }

    if (preview) URL.revokeObjectURL(preview);
    onClose();
  };

  const handlePagePositionSelected = async () => {
    if (!uploadedImageId) return;
    const imgId = uploadedImageId;
    const pn = Number(pageNum);
    const px = Number(pageX);
    const py = Number(pageY);
    if (!Number.isFinite(pn) || pn < 1 || !Number.isFinite(px) || !Number.isFinite(py)) {
      return;
    }

    if (selectedFieldId) {
      await updateField(selectedFieldId, {
        value: { imageId: imgId, imageX: px, imageY: py },
        valueType: 'image' as const,
        status: 'manual',
      });
      const field = fields.find((f) => f.id === selectedFieldId);
      if (field) {
        addProfileValue({
          fieldName: field.name,
          suggestKey: field.suggestKey,
          type: 'image',
          imageId: imgId,
        });
      }
    } else {
      const newField: FormField = {
        id: 'manual-img--' + Date.now(),
        name: '이미지',
        valueType: 'image',
        value: { imageId: imgId, imageX: px, imageY: py },
        status: 'manual',
        target: { kind: 'page', id: '' },
        excluded: false,
        candidates: [],
      };
      setFields((prev) => [...prev, newField]);
      if (activeFileId) {
        const f = files.find((f) => f.id === activeFileId);
        if (f) {
          updateFile(activeFileId, {
            fields: [...(f.fields || []), newField],
          });
        }
      }
    }

    if (preview) URL.revokeObjectURL(preview);
    onClose();
  };

  const handleCancel = () => {
    if (preview) URL.revokeObjectURL(preview);
    onClose();
  };

  // 업로드 단계
  if (step === 'upload') {
    return (
      <Modal open={true} onClose={handleCancel} title="이미지 올리기" size="sm">
        <div className={styles.imageUpload}>
          <div
            className={styles.uploadArea}
            onDrop={handleDrop}
            onDragOver={(e) => e.preventDefault()}
            onClick={() => fileInputRef.current?.click()}
          >
            <svg className={styles.uploadAreaIcon} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="17 8 12 3 7 8" />
              <line x1="12" y1="3" x2="12" y2="15" />
            </svg>
            <div className={styles.uploadAreaText}>
              이미지를 여기에 끌어다 놓거나<br />
              버튼을 클릭해 선택할 수 있어요.
            </div>
            <div className={styles.uploadAreaHint}>
              PNG, JPG, GIF · 최대 5MB
            </div>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handleFileChange}
            style={{ display: 'none' }}
          />

          {preview && (
            <div className={styles.previewWrap}>
              <img src={preview} alt="미리보기" className={styles.preview} />
              <span className={styles.previewLabel}>선택된 파일</span>
            </div>
          )}

          <div className={styles.widthRow}>
            <label className={styles.widthLabel}>
              <span>최대 너비</span>
              <input
                type="number"
                className={styles.widthInput}
                value={width ?? ''}
                onChange={e => setWidth(e.target.value ? Number(e.target.value) : null)}
                min={1}
                max={10000}
                placeholder="원본 유지"
              />
              <span className={styles.widthUnit}>px</span>
            </label>
          </div>

          <div className={styles.imageModalActions}>
            <button className={styles.cancelBtn} onClick={handleCancel}>
              취소
            </button>
            <button
              className={styles.confirmBtn}
              onClick={handleUpload}
              disabled={!file}
            >
              올리기
            </button>
          </div>
        </div>
      </Modal>
    );
  }

  // 위치 선택 모드 선택 단계 (셀 선택 / 페이지 직접 배치)
  if (step === 'choose-mode') {
    return (
      <Modal open={true} onClose={handleCancel} title="이미지 위치 선택" size="sm">
        <div className={styles.imageUpload}>
          <p className={styles.imageModalDesc}>
            이미지를 넣을 방법을 골라 주세요.
          </p>

          {uploadedImageId && (
            <div className={styles.uploadedImageThumb}>
              <img
                src={imageUrls[uploadedImageId] ?? undefined}
                alt="업로드된 이미지"
                className={styles.uploadedImageThumbImg}
              />
              <span className={styles.uploadedImageThumbLabel}>업로드됨</span>
            </div>
          )}

          <div className={styles.positionModeList}>
            <button
              className={styles.positionModeBtn}
              onClick={() => setStep('select-cell')}
            >
              <svg className={styles.positionModeIcon} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                <rect x="3" y="3" width="18" height="18" rx="2" />
                <line x1="9" y1="3" x2="9" y2="21" />
                <line x1="15" y1="3" x2="15" y2="21" />
                <line x1="3" y1="9" x2="21" y2="9" />
                <line x1="3" y1="15" x2="21" y2="15" />
              </svg>
              <span className={styles.positionModeTitle}>문서에서 셀 선택</span>
              <span className={styles.positionModeDesc}>
                표에서 셀을 클릭하면 그 셀 안에 이미지가 떠 있는 형태로 들어가요.
              </span>
            </button>

            <button
              className={styles.positionModeBtn}
              onClick={() => setStep('page-position')}
            >
              <svg className={styles.positionModeIcon} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                <rect x="3" y="3" width="18" height="18" rx="2" />
                <circle cx="12" cy="12" r="2.5" />
              </svg>
              <span className={styles.positionModeTitle}>페이지에 직접 배치</span>
              <span className={styles.positionModeDesc}>
                페이지 번호와 x, y 좌표를 입력해 원하는 위치에 정확히 놓아요.
              </span>
            </button>
          </div>

          <div className={styles.imageModalActions}>
            <button className={styles.cancelBtn} onClick={handleCancel}>
              취소
            </button>
          </div>
        </div>
      </Modal>
    );
  }

  // 페이지 직접 배치 단계
  if (step === 'page-position') {
    return (
      <Modal open={true} onClose={handleCancel} title="페이지에 이미지 배치" size="sm">
        <div className={styles.imageUpload}>
          <p className={styles.imageModalDesc}>
            이미지가 들어갈 페이지와 좌표를 입력해 주세요.<br />
            좌표는 페이지 왼쪽 위 모서리(0, 0) 기준이에요.
          </p>

          {uploadedImageId && (
            <div className={styles.uploadedImageThumb}>
              <img
                src={imageUrls[uploadedImageId] ?? undefined}
                alt="업로드된 이미지"
                className={styles.uploadedImageThumbImg}
              />
              <span className={styles.uploadedImageThumbLabel}>업로드됨</span>
            </div>
          )}

          <div className={styles.pagePositionInputs}>
            <label className={styles.pagePositionLabel}>
              <span>페이지 번호</span>
              <input
                type="number"
                className={styles.pagePositionInput}
                value={pageNum}
                onChange={e => setPageNum(e.target.value)}
                min={1}
                placeholder="1"
              />
              <span className={styles.pagePositionUnit}>페이지 (1부터)</span>
            </label>

            <label className={styles.pagePositionLabel}>
              <span>X 좌표</span>
              <input
                type="number"
                className={styles.pagePositionInput}
                value={pageX}
                onChange={e => setPageX(e.target.value)}
                min={0}
                max={5000}
                placeholder="0"
              />
              <span className={styles.pagePositionUnit}>px</span>
            </label>

            <label className={styles.pagePositionLabel}>
              <span>Y 좌표</span>
              <input
                type="number"
                className={styles.pagePositionInput}
                value={pageY}
                onChange={e => setPageY(e.target.value)}
                min={0}
                max={5000}
                placeholder="0"
              />
              <span className={styles.pagePositionUnit}>px</span>
            </label>
          </div>

          <div className={styles.imageModalActions}>
            <button className={styles.cancelBtn} onClick={handleCancel}>
              취소
            </button>
            <button
              className={styles.confirmBtn}
              onClick={handlePagePositionSelected}
              disabled={!pageNum || !pageX || !pageY}
            >
              배치하기
            </button>
          </div>
        </div>
      </Modal>
    );
  }

  // 셀 선택 단계
  if (step === 'select-cell') {
    return (
      <Modal open={true} onClose={handleCancel} title="이미지를 넣을 위치 선택" size="md">
        <div className={styles.imageUpload}>
          <p className={styles.imageModalDesc}>
            이미지를 넣을 셀을 문서에서 골라 주세요.<br />
            고른 셀에 이미지가 떠 있는 형태로 들어가요.
          </p>

          {uploadedImageId && (
            <div className={styles.uploadedImageThumb}>
              <img
                src={imageUrls[uploadedImageId] ?? undefined}
                alt="업로드된 이미지"
                className={styles.uploadedImageThumbImg}
              />
              <span className={styles.uploadedImageThumbLabel}>업로드됨</span>
            </div>
          )}

          {/* 셀 선택 문서 뷰어 */}
          <div
            className={styles.cellSelectViewer}
            ref={containerRef}
            onClick={(e) => {
              // DocumentViewer의 셀 클릭 처리 활용
              const target = e.target as HTMLElement;
              const td = target.closest('td[data-field]') as HTMLElement | null;
              if (td && td.dataset.field) {
                handleCellSelected(td.dataset.field);
              }
            }}
          >
            {docHtml ? (
              <div dangerouslySetInnerHTML={{ __html: docHtml }} />
            ) : (
              <div className={styles.cellSelectEmpty}>
                문서를 읽을 수 없어요. 다른 파일을 선택해 주세요.
              </div>
            )}
          </div>

          <div className={styles.imageModalActions}>
            <button className={styles.cancelBtn} onClick={handleCancel}>
              취소
            </button>
            <button
              className={styles.confirmBtn}
              onClick={() => {
                if (selectedCellIdState) {
                  handleCellSelected(selectedCellIdState);
                }
              }}
              disabled={!selectedCellIdState}
            >
              선택 완료
            </button>
          </div>
        </div>
      </Modal>
    );
  }

  return null;
}

// ── 셀 선택용 경량 문서 HTML 생성 ──────────────────────────
// ImageUploadModal의 셀 선택 단계에서 문서 미리보기로 사용.
// 전체 DocumentViewer 렌더링 없이 셀 클릭 가능한 최소 HTML만 생성.
function buildCellSelectionHtml(doc: ParsedDoc, fields: FormField[]): string {
  const fieldMap = new Map<string, FormField>();
  for (const f of fields) {
    if (!f.excluded) fieldMap.set(f.target.id, f);
  }

  const escape = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  const sectionsHtml: string[] = [];
  const sections = doc.sections.length > 0 ? doc.sections : [Object.values(doc.paragraphs)];
  for (const section of sections) {
    for (const p of section) {
      if (p.inCell) continue;
      // 문단 내 표 렌더링
      for (const item of p.items) {
        if (item.t === 'table') {
          sectionsHtml.push(renderCellSelectTable(item.table, fieldMap, escape));
        }
      }
    }
  }
  // 표 없는 문서 대비: paragraphs 직접 순회
  if (sectionsHtml.length === 0) {
    for (const section of sections) {
      for (const p of section) {
        if (p.inCell) continue;
        for (const item of p.items) {
          if (item.t === 'table') {
            sectionsHtml.push(renderCellSelectTable(item.table, fieldMap, escape));
          }
        }
      }
    }
  }
  return sectionsHtml.join('');
}

function renderCellSelectTable(
  table: ParsedDoc['tables'][string],
  fieldMap: Map<string, FormField>,
  escape: (s: string) => string,
): string {
  const n = Math.max(1, table.colCnt);
  const widths = new Array(n).fill(0);
  const counts = new Array(n).fill(0);
  for (const cell of table.cells) {
    if (cell.colSpan === 1 && cell.col < n && cell.width != null) {
      widths[cell.col] += cell.width;
      counts[cell.col]++;
    }
  }
  const defaultW = table.width ? table.width / n : 0;
  const w = widths.map((sum, i) => (counts[i] > 0 ? sum / counts[i] : defaultW || 1));
  const total = w.reduce((a, b) => a + b, 0);
  const percents = w.map((v) => (total > 0 ? (v / total) * 100 : 100 / n));

  const rows: string[] = [];
  for (let r = 0; r < table.rowCnt; r++) {
    const cells: string[] = [];
    for (let c = 0; c < table.colCnt; c++) {
      const cell = table.cells.find((cell) => cell.row === r && cell.col === c);
      if (!cell) continue;
      const field = fieldMap.get(cell.id);
      const isField = !!field;
      const cls = `doc-table-cell${isField ? ' field-hit' : ''}`;
      const style = `style="width:${percents[cell.col].toFixed(1)}%; min-width:40px;"`;
      const content = field && field.value?.imageId
        ? `<span class="field-has-image">[이미지 있음]</span>`
        : escape(cell.text.slice(0, 60));
      cells.push(
        `<td class="${cls}" data-field="${cell.id}"${style}><div class="doc-cell-inner">${content}</div></td>`
      );
      if (cell.colSpan > 1) c += cell.colSpan - 1;
    }
    rows.push(`<tr>${cells.join('')}</tr>`);
  }
  const colgroup = `<colgroup>${percents.map((p) => `<col style="width:${p.toFixed(1)}%">`).join('')}</colgroup>`;
  return `<table class="doc-table">${colgroup}<tbody>${rows.join('')}</tbody></table>`;
}
function DesktopGate() {
  return (
    <div className={styles.desktopGate}>
      <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="var(--color-text-sub)" strokeWidth="1.5">
        <rect x="2" y="3" width="20" height="14" rx="2" />
        <path d="M8 21h8M12 17v4" />
      </svg>
      <h2 className={styles.gateTitle}>데스크톱 브라우저에서 열어 주세요</h2>
      <p className={styles.gateSub}>이 서비스는 PC의 Chrome·Edge·Safari에서 쓸 수 있어요.</p>
    </div>
  );
}

// ── 토스트 (떠나기 확인) ────────────────────────────────────
function Toast() {
  const { modal, closeModal } = useWorkspace();

  useEffect(() => {
    if (modal !== 'left-confirm') return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [modal]);

  if (modal !== 'left-confirm') return null;

  return (
    <div className={styles.toast}>
      <button className={styles.toastClose} onClick={closeModal} aria-label="닫기">
        <X size={16} />
      </button>
      <span className={styles.toastText}>작업을 계속하시겠어요? 페이지를 떠나면 작업 내용이 사라져요.</span>
    </div>
  );
}
