"use client";

// AppShell: WorkspaceProvider · DesktopGate · LeaveGuard · Toast
import { useEffect, useRef, useState, useCallback, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { WorkspaceProvider } from './WorkspaceProvider';
import Modal from './Modal';
import { useWorkspace } from './WorkspaceProvider';
import { processFile } from '../lib/client/upload';
import { putImage } from '../lib/client/images';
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
    onDownloadConfirm,
    demoMode,
    setIsUploading,
    setFields,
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

  // /work에서 파일이 없으면 /로 리다이렉트
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (window.location.pathname === '/work' && !files.some((f) => f.stage === 'converting' || f.stage === 'ready')) {
      window.history.replaceState(null, '', '/');
    }
  }, [files]);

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
          onConfirm={() => {
            closeModal();
            onDownloadConfirm?.();
          }}
          onCancel={closeModal}
        />
      )}

      {modal === 'image-upload' && (
        <ImageUploadModal onClose={closeModal} />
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
function DownloadWarningModal({ count, fieldNames, onConfirm, onCancel }: {
  count: number;
  fieldNames: string[];
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Modal open={true} onClose={onCancel} title="아직 확인하지 않은 칸이 있어요" size="sm">
      <p>
        <strong style={{ color: 'var(--color-manual-dot)' }}>{count}개</strong>의 칸이 아직 확인되지 않았어요.
        그래도 받을까요?
      </p>
      {fieldNames.length > 0 && (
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
function ImageUploadModal({ onClose }: { onClose: () => void }) {
  const { updateField, selectedFieldId, closeModal, addProfileValue, fields } = useWorkspace();
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [width, setWidth] = useState<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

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
    if (!file || !selectedFieldId) {
      if (preview) URL.revokeObjectURL(preview);
      onClose();
      return;
    }
    try {
      const img = await putImage(file, true, undefined, width ?? undefined);
      await updateField(selectedFieldId, { value: { imageId: img.id }, valueType: 'image' as const, status: 'manual' });
      const field = fields.find((f) => f.id === selectedFieldId);
      if (field) {
        addProfileValue({
          fieldName: field.name,
          suggestKey: field.suggestKey,
          type: 'image',
          imageId: img.id,
        });
      }
    } catch (e) {
      console.error('handleUpload error:', e);
    }
    if (preview) URL.revokeObjectURL(preview);
    onClose();
  };

  const handleCancel = () => {
    if (preview) URL.revokeObjectURL(preview);
    onClose();
  };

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
            disabled={!file || !selectedFieldId}
          >
            올리기
          </button>
        </div>
      </div>
    </Modal>
  );
}

// ── 데스크톱 전용 안내 ─────────────────────────────────────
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
