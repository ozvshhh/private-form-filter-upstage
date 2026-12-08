"use client";

// CompletedView: 완성본 보기 (명세서 6장)
// HWPX: @rhwp/core, PDF: pdfjs-dist
// 다중 페이지 렌더 + 스크롤
// 캔버스 렌더 후 toDataURL → React state → img 렌더링 (React DOM 관리)
import { useEffect, useState, useCallback, useRef } from 'react';
import { useWorkspace } from '../WorkspaceProvider';
import styles from './CompletedView.module.css';
import { Eye, Scan, Download } from 'lucide-react';
import { loadPdfJs } from '../../lib/document';
import { fillHwpx } from '../../lib/hwpx/fill';
import { getFillImage } from '../../lib/client/images';
import { HwpDocument } from '@rhwp/core';

export default function CompletedView() {
  const { files, activeFileId, selectedFieldId, fields } = useWorkspace();
  const activeFile = files.find((f) => f.id === activeFileId);

  const [rhwpReady, setRhwpReady] = useState(false);
  const [pdfJsReady, setPdfJsReady] = useState(false);
  const [pageCount, setPageCount] = useState(0);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [pageImages, setPageImages] = useState<string[]>([]);
  const [filledBytes, setFilledBytes] = useState<Uint8Array | null>(null);

  // 변환된 원본 파일 다운로드
  const handleDownloadOriginal = () => {
    if (!activeFile?.data || !(activeFile.data instanceof ArrayBuffer)) return;
    const blob = new Blob([activeFile.data], {
      type: activeFile.format === 'hwpx' ? 'application/hwp+zip' : 'application/pdf',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = activeFile.name.endsWith('.hwp') ? activeFile.name.replace(/\.hwp$/i, '.hwpx') : activeFile.name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  // 선택된 필드가 있으면 첫 페이지로 스크롤
  useEffect(() => {
    if (selectedFieldId && activeFile && activeFile.stage === 'ready') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, [selectedFieldId, activeFile]);

  // @rhwp/core 초기화
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const mod = await import('@rhwp/core');
        await mod.default({ module_or_path: '/rhwp_bg.wasm' });
        if (!cancelled) setRhwpReady(true);
      } catch (e) {
        console.error('@rhwp/core 초기화 실패:', e);
        if (!cancelled) setRenderError('문서 뷰어 초기화 실패');
      }
    })();
    return () => { cancelled = true; };
  }, []);

  // pdfjs-dist 로딩
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        await loadPdfJs();
        if (!cancelled) setPdfJsReady(true);
      } catch (e) {
        console.error('pdfjs-dist 로딩 실패:', e);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  // HWPX 렌더링 (캔버스 → dataURL → img)
  const renderHwpx = useCallback(async (data: ArrayBuffer) => {
    try {
      const doc = new HwpDocument(new Uint8Array(data));
      const count = doc.pageCount();
      console.log(`[CompletedView] HWPX 페이지 개수: ${count}`);
      setPageCount(count);
      setRenderError(null);

      const images: string[] = [];
      for (let i = 0; i < count; i++) {
        const canvas = document.createElement('canvas');
        const page = Math.min(i, count - 1);
        await doc.renderPageToCanvas(page, canvas, 1);
        images.push(canvas.toDataURL('image/png'));
      }
      setPageImages(images);
      console.log(`[CompletedView] 페이지 렌더링 완료, 이미지 데이터 URL 개수: ${images.length}`);
    } catch (e) {
      console.error('HWPX 렌더링 실패:', e);
      setRenderError(String(e));
    }
  }, []);

  // PDF 렌더링 (캔버스 → dataURL → img)
  const renderPdf = useCallback(async (data: ArrayBuffer) => {
    try {
      const pdfjs = await import('pdfjs-dist');
      pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';

      const pdf = await pdfjs.getDocument({ data }).promise;
      setPageCount(pdf.numPages);
      setRenderError(null);

      const images: string[] = [];
      for (let i = 0; i < pdf.numPages; i++) {
        const canvas = document.createElement('canvas');
        const pageNum = i + 1;
        const page = await pdf.getPage(pageNum);
        const viewport = page.getViewport({ scale: 1.5 });
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        await page.render({ canvas, viewport }).promise;
        images.push(canvas.toDataURL('image/png'));
      }
      setPageImages(images);
    } catch (e) {
      console.error('PDF 렌더링 실패:', e);
      setRenderError(String(e));
    }
  }, []);

  // HWPX 렌더링 트리거
  useEffect(() => {
    if (!activeFile || activeFile.format !== 'hwpx' || !activeFile.data || !rhwpReady) return;
    if (!(activeFile.data instanceof ArrayBuffer)) return;
    setPageImages([]);
    renderHwpx(activeFile.data);
  }, [activeFile, rhwpReady, renderHwpx, filledBytes]);

  // 채워진 HWPX 생성 (디바운스)
  const fieldsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (fieldsTimerRef.current) clearTimeout(fieldsTimerRef.current);
    if (!activeFile || activeFile.format !== 'hwpx' || !activeFile.data || !rhwpReady) {
      setFilledBytes(null);
      return;
    }
    const data = activeFile.data;
    fieldsTimerRef.current = setTimeout(() => {
      (async () => {
        try {
          const fieldsToFill = fields.filter((f) => !f.excluded && f.value);
          const filled = await fillHwpx(data, fieldsToFill, getFillImage);
          setFilledBytes(filled);
        } catch (e) {
          console.error('채워진 HWPX 생성 실패:', e);
          setFilledBytes(null);
        }
      })();
    }, 300);
    return () => {
      if (fieldsTimerRef.current) clearTimeout(fieldsTimerRef.current);
    };
  }, [activeFile, fields, rhwpReady]);

  // 채워진 HWPX 렌더
  useEffect(() => {
    if (!filledBytes || !rhwpReady) return;
    setPageImages([]);
    renderHwpx(filledBytes.slice().buffer);
  }, [filledBytes, rhwpReady]);

  // PDF 렌더링 트리거
  useEffect(() => {
    if (!activeFile || activeFile.format !== 'pdf' || !activeFile.data || !pdfJsReady) return;
    if (!(activeFile.data instanceof ArrayBuffer)) return;
    setPageImages([]);
    renderPdf(activeFile.data);
  }, [activeFile, pdfJsReady, renderPdf]);

  if (!activeFile) {
    return (
      <div className={styles.container}>
        <div className={styles.empty}>
          <Scan size={40} strokeWidth={1.5} />
          <p>파일을 올려 주세요</p>
        </div>
      </div>
    );
  }

  if (activeFile.stage === 'error') {
    return (
      <div className={styles.container}>
        <div className={styles.empty}>
          <Scan size={40} strokeWidth={1.5} />
          <p>{activeFile.error || '처리 중 오류가 발생했어요'}</p>
        </div>
      </div>
    );
  }

  if (activeFile.stage !== 'ready') {
    return (
      <div className={styles.container}>
        <div className={styles.empty}>
          <Eye size={40} strokeWidth={1.5} />
          <p>양식을 읽는 중이에요...</p>
        </div>
      </div>
    );
  }

  const isHwpx = activeFile.format === 'hwpx';
  const isPdf = activeFile.format === 'pdf';
  const isDocx = activeFile.format === 'docx';

  return (
    <div className={styles.container}>
      {/* 원본 파일 다운로드 버튼 */}
      {activeFile.data && activeFile.data instanceof ArrayBuffer && (
        <button
          className={styles.downloadBtn}
          onClick={handleDownloadOriginal}
          title="변환된 원본 파일 다운로드"
        >
          <Download size={16} />
          원본 다운로드
        </button>
      )}

      {/* 렌더링 영역 (다중 페이지, 스크롤 가능) */}
      <div className={`${styles.canvasWrapper} ${styles.scrollable}`}>
        {renderError ? (
          <div className={styles.empty}>
            <Scan size={40} strokeWidth={1.5} />
            <p>{renderError}</p>
          </div>
        ) : pageImages.length === 0 && (isHwpx || isPdf) ? (
          <div className={styles.empty}>
            <Eye size={40} strokeWidth={1.5} />
            <p>렌더링 중...</p>
          </div>
        ) : (
          <div className={styles.pageList}>
            {pageImages.map((src, i) => (
              <img
                key={i}
                src={src}
                alt={`페이지 ${i + 1}`}
                className={styles.pageImage}
                draggable={false}
              />
            ))}
          </div>
        )}

        {/* DOCX 미지원 */}
        {isDocx && (
          <div className={styles.empty}>
            <Eye size={40} strokeWidth={1.5} />
            <p>DOCX 양식은 아직 준비 중이에요.</p>
          </div>
        )}
      </div>

      {/* 페이지 정보 */}
      {(isHwpx || isPdf) && pageCount > 0 && (
        <div className={styles.pageInfoOnly}>
          {pageCount}페이지
        </div>
      )}
    </div>
  );
}
