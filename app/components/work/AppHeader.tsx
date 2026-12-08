"use client";

// 작업 화면 헤더: 로고 · 체험 중 배지 · 개인정보 pill · 내려받기 버튼
import { useWorkspace } from '../WorkspaceProvider';
import styles from './AppHeader.module.css';
import { Lock, Download, FileText } from 'lucide-react';
import { fillHwpx } from '../../lib/hwpx/fill';
import { getFillImage } from '../../lib/client/images';

export default function AppHeader() {
  const { demoMode, files, activeFileId, modal, openModal, closeModal, updateFile, setOnDownloadConfirm, fields } = useWorkspace();
  const activeFile = files.find((f) => f.id === activeFileId);

  const readyCount = files.filter((f) => f.stage === 'ready').length;
  const unresolvedCount = files
    .filter((f) => f.id === activeFileId)
    .flatMap((f) => f.fields)
    .filter((fld) => !fld.excluded && (fld.status === 'needs' || fld.status === 'manual')).length;

  const handleDownloadOriginal = async (confirm: boolean) => {
    if (!confirm) {
      // 경고 모달 열기 (미확인 칸이 있을 때만)
      if (unresolvedCount > 0) {
        const fieldNames = files
          .find((f) => f.id === activeFileId)
          ?.fields
          .filter((fld) => !fld.excluded && (fld.status === 'needs' || fld.status === 'manual'))
          .slice(0, 5)
          .map((fld) => fld.name) || [];
        // 확인 시 다운로드 실행할 콜백 설정
        setOnDownloadConfirm(() => handleDownloadOriginal(true));
        openModal('download-warning', {
          unresolvedCount,
          fileId: activeFileId!,
          fieldNames,
        });
        return;
      }
      // 미확인 칸이 없으면 바로 다운로드
      confirm = true;
    }

    // 실제 다운로드
    if (!activeFile?.data) return;
    if (!activeFileId) return;

    try {
      const filled = await fillHwpx(
        activeFile.data,
        fields.filter((f) => !f.excluded && f.value),
        getFillImage,
      );

      const blob = new Blob([new Uint8Array(filled)], { type: 'application/hwp+zip' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = activeFile.name.replace(/\.hwp$/, '.hwpx');
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      // 다운로드 완료 표시
      updateFile(activeFileId, { downloaded: true });
    } catch (e) {
      console.error('다운로드 실패:', e);
    }
  };

  const handleDownloadPdf = () => {
    // TODO: PDF 다운로드 (P1)
  };

  const doDownload = () => handleDownloadOriginal(false); // 항상 경고 모달 먼저

  return (
    <header className={styles.header}>
      <div className={styles.left}>
        <div className={styles.logo}>
          <LogoMark />
          <span className={styles.wordmark}>private-form-filler</span>
        </div>
        {demoMode && (
          <span className={styles.demoBadge}>
            <span className={styles.demoDot} />
            체험 중
          </span>
        )}
        <span className={styles.privacyBadge}>
          <Lock size={12} />
          개인정보 보호
        </span>
      </div>

      <div className={styles.right}>
        {activeFile && (
          <>
            <button
              className={styles.downloadBtn}
              onClick={handleDownloadPdf}
              disabled={!activeFile.pdf || activeFile.pdf.status === 'error'}
              title="PDF로 받기 (준비 중)"
            >
              <Download size={16} />
              PDF로 받기
            </button>
            <button
              className={`${styles.downloadBtn} ${styles.primary}`}
              onClick={doDownload}
            >
              <FileText size={16} />
              원본 양식으로 받기
            </button>
          </>
        )}
        {!activeFile && (
          <span className={styles.emptyHint}>파일을 올려 주세요</span>
        )}
      </div>
    </header>
  );
}

// 로고 이미지 (public/icon.png 사용)
function LogoMark({ size = 30 }: { size?: number }) {
  return (
    <img
      src="/icon.png"
      alt="로고"
      width={size}
      height={size}
      style={{ flexShrink: 0, display: 'block' }}
    />
  );
}
