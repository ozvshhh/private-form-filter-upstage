"use client";

// 작업 화면 헤더: 로고 · 체험 중 배지 · 개인정보 pill · 내려받기 버튼
import { useWorkspace } from '../WorkspaceProvider';
import styles from './AppHeader.module.css';
import { Lock, Download, FileText } from 'lucide-react';
import { fillHwpx } from '../../lib/hwpx/fill';
import { getFillImage } from '../../lib/client/images';
import { useRef } from 'react';

export default function AppHeader() {
  const { demoMode, files, activeFileId, modal, openModal, closeModal, updateFile, setOnDownloadConfirm, fields, triggerDownload } = useWorkspace();
  const activeFile = files.find((f) => f.id === activeFileId);
  const isDownloadingRef = useRef(false);

  const readyCount = files.filter((f) => f.stage === 'ready').length;
  const unresolvedCount = files
    .filter((f) => f.id === activeFileId)
    .flatMap((f) => f.fields)
    .filter((fld) => !fld.excluded && (fld.status === 'needs' || fld.status === 'manual')).length;

  const handleDownloadOriginal = async () => {
    // 이미 다운로드 중이면 무시 (1회만 실행)
    if (isDownloadingRef.current) return;
    isDownloadingRef.current = true;

    // 실제 다운로드
    if (!activeFile?.data) {
      isDownloadingRef.current = false;
      return;
    }
    if (!activeFileId) {
      isDownloadingRef.current = false;
      return;
    }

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
    } finally {
      isDownloadingRef.current = false;
      // 다운로드 시도 후 저장값 비우기
      setOnDownloadConfirm(null);
    }
  };

  const handleDownloadPdf = () => {
    // TODO: PDF 다운로드 (P1)
  };

  const doDownload = () => {
    // 조건 탐색: 미해결 칸 또는 빈양식이면 모달만 오픈
    if (!activeFile?.data) {
      const fieldNames = files
        .find((f) => f.id === activeFileId)
        ?.fields
        .filter((fld) => !fld.excluded && (fld.status === 'needs' || fld.status === 'manual'))
        .slice(0, 5)
        .map((fld) => fld.name) || [];
      setOnDownloadConfirm(() => handleDownloadOriginal());
      openModal('download-warning', {
        unresolvedCount: 0,
        fileId: activeFileId!,
        fieldNames,
        isEmpty: true,
      });
      return;
    }
    if (unresolvedCount > 0) {
      const fieldNames = files
        .find((f) => f.id === activeFileId)
        ?.fields
        .filter((fld) => !fld.excluded && (fld.status === 'needs' || fld.status === 'manual'))
        .slice(0, 5)
        .map((fld) => fld.name) || [];
      setOnDownloadConfirm(() => handleDownloadOriginal());
      openModal('download-warning', {
        unresolvedCount,
        fileId: activeFileId!,
        fieldNames,
        isEmpty: false,
      });
      return;
    }
    // 조건 OK → 바로 다운로드
    handleDownloadOriginal();
  };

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
