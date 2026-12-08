"use client";

// 파일 사이드바: 파일 목록 + 파일 추가
import { useWorkspace, FileUpload, PendingUpload } from '../WorkspaceProvider';
import styles from './FileSidebar.module.css';
import { Upload, X, AlertCircle } from 'lucide-react';
import { useRef, useEffect, useState } from 'react';
import Fuse from 'fuse.js';
import { extractFormat } from '../../lib/document';

export default function FileSidebar() {
  const { files, activeFileId, setActiveFileId, addFiles, updateFile, removeFile, processingFileId, setProcessingFileId, pendingUploads, setPendingUploads, openModal, processUploads } = useWorkspace();
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const [searchQuery, setSearchQuery] = useState('');

  // 파일 검색 (Fuse.js 점수 + 단순 포함 필터링)
  const filteredFiles = (() => {
    if (!searchQuery.trim()) return files;
    const query = searchQuery.trim();
    const queryTokens = query.toLowerCase().split(/\s+/).filter(Boolean);
    if (queryTokens.length === 0) return files;

    // 1. 단순 포함 매칭으로 필터링 (한글·영어 모두 대응)
    const candidates = files.filter((f) => {
      const name = f.name.toLowerCase();
      return queryTokens.every((t) => name.includes(t));
    });

    if (candidates.length === 0) return [];

    // 2. Fuse.js로 점수 계산 및 정렬
    const fuse = new Fuse(candidates, {
      keys: ['name'],
      threshold: 0.4,
      includeScore: true,
      ignoreLocation: true,
    });

    const results = fuse.search(query);
    return results.map((r) => r.item);
  })();

  // 파일이 없으면 + 파일 추가 버튼 강조
  const hasFiles = files.length > 0;

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(true);
  };

  const handleDragLeave = () => setDragging(false);

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const fileList = Array.from(e.dataTransfer.files);
    if (fileList.length === 0) return;
    handleFiles(fileList);
  };

  const handleSelect = () => inputRef.current?.click();

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = Array.from(e.target.files || []);
    if (fileList.length === 0) return;
    handleFiles(fileList);
    e.target.value = '';
  };

  const handleFiles = (fileList: File[]) => {
    if (fileList.length > 5) {
      // TODO: 안내
      return;
    }
    const uploads: FileUpload[] = fileList.map((file) => ({
      file,
      format: extractFormat(file.name),
      warned: false,
    }));
    const fileIds = addFiles(uploads);

    // 업로드 대기열 설정 + 즉시 처리 시작 (경고창 없이)
    const pending: PendingUpload[] = fileList.map((file, idx) => ({
      file,
      format: extractFormat(file.name),
      fileId: fileIds[idx],
    }));
    setPendingUploads(pending);
    processUploads(pending);
  };

  const stageLabel = (stage: string, error?: string) => {
    switch (stage) {
      case 'converting': return 'HWP 변환 중';
      case 'reading': return '구조 읽는 중';
      case 'extracting': return '칸 찾는 중';
      case 'matching': return '키 추천 중';
      case 'ready': return error ? '오류' : '완료';
      case 'error': return error || '오류';
      default: return stage;
    }
  };

  const stageDot = (stage: string) => {
    switch (stage) {
      case 'converting':
      case 'reading':
      case 'extracting':
      case 'matching': return 'pending';
      case 'ready': return 'done';
      case 'error': return 'manual';
      default: return 'pending';
    }
  };

  return (
    <aside className={styles.sidebar}>
      <div className={styles.sidebarHead}>
        <h2 className={styles.sidebarTitle}>파일</h2>
      </div>

      <div
        className={`${styles.dropArea} ${dragging ? styles.dragging : ''}`}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        <input
          ref={inputRef}
          type="file"
          multiple
          accept=".hwp,.hwpx,.docx,.pdf"
          className={styles.hiddenInput}
          onChange={handleFileChange}
        />
        <div
          className={styles.dropContent}
          onClick={() => inputRef.current?.click()}
        >
          <div className={styles.addIcon}>
            <Upload size={20} strokeWidth={2} />
          </div>
          <span className={styles.addLabel}>+ 파일 추가</span>
        </div>
      </div>

      <div className={styles.searchArea}>
        <input
          type="text"
          className={styles.searchInput}
          placeholder="파일 검색"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
        />
        {searchQuery && (
          <button className={styles.searchClear} onClick={() => setSearchQuery('')}>
            <X size={14} />
          </button>
        )}
      </div>

      <ul className={styles.fileList}>
        {filteredFiles.map((file) => (
          <li
            key={file.id}
            className={`${styles.fileCard} ${file.id === activeFileId ? styles.active : ''}`}
            onClick={() => setActiveFileId(file.id)}
          >
            <div className={styles.fileCardMain}>
              <div className={styles.fileIcon}>
                <FileIcon format={file.format} />
              </div>
              <div className={styles.fileInfo}>
                <span className={styles.fileName}>{file.name}</span>
                <span className={styles.fileMeta}>
                  <span className={`${styles.fileStatus} ${styles[stageDot(file.stage)]}`}>
                    {stageLabel(file.stage, file.error)}
                  </span>
                  <span className={styles.fileDate}>{formatDate(file.startedAt)}</span>
                </span>
              </div>
            </div>
            <button
              className={styles.removeBtn}
              onClick={(e) => { e.stopPropagation(); removeFile(file.id); }}
              aria-label="파일 제거"
            >
              <X size={14} />
            </button>
          </li>
        ))}
        {filteredFiles.length === 0 && (
          <li className={styles.emptyList}>
            <span>올린 파일이 없어요</span>
          </li>
        )}
      </ul>
    </aside>
  );
}

// 업로드 날짜 포맷
function formatDate(ts: number): string {
  const d = new Date(ts);
  const yy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${yy}.${mm}.${dd} ${hh}:${mi}`;
}

// 파일 종류별 아이콘 (간단한 SVG)
function FileIcon({ format }: { format: string }) {
  const color = format === 'pdf' ? '#F4F9FF' : format === 'docx' ? '#FFF6E5' : '#F2F4F6';
  const border = format === 'pdf' ? '#3182F6' : format === 'docx' ? '#FF9F0A' : '#D1D6DB';
  return (
    <svg width="32" height="32" viewBox="0 0 32 32" style={{ flexShrink: 0 }}>
      <rect x="4" y="2" width="22" height="28" rx="3" fill={color} stroke={border} strokeWidth="1.5" />
      <path d="M12 2 L12 10 L22 10" fill="none" stroke={border} strokeWidth="1.5" strokeLinejoin="round" />
      {format === 'pdf' && <text x="16" y="22" fontSize="9" fontWeight="700" fill={border} textAnchor="middle">PDF</text>}
      {format === 'docx' && <text x="16" y="22" fontSize="7" fontWeight="700" fill={border} textAnchor="middle">DOCX</text>}
      {(format === 'hwp' || format === 'hwpx') && <text x="16" y="22" fontSize="7" fontWeight="700" fill={border} textAnchor="middle">{(format === 'hwp' ? 'HWP' : 'HWPX')}</text>}
    </svg>
  );
}
