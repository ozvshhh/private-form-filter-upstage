"use client";

// ViewerPane: 문서 보기 + 완성본 보기 전환 래퍼 (명세서 7장)
import { useState } from 'react';
import { useWorkspace } from '../WorkspaceProvider';
import styles from './DocumentViewer.module.css';
import { PencilLine, Eye } from 'lucide-react';
import DocumentViewer from './DocumentViewer';
import CompletedView from './CompletedView';

type ViewMode = 'editor' | 'final';

export default function ViewerPane() {
  const { files, activeFileId } = useWorkspace();
  const activeFile = files.find((f) => f.id === activeFileId);
  const [viewMode, setViewMode] = useState<ViewMode>('editor');

  // 완성본 보기 가능 여부 (PDF는 편집=완성본 동일하므로 항상 편집 보기)
  const canFinal = activeFile && activeFile.stage === 'ready' && activeFile.format !== 'pdf';

  return (
    <div className={styles.viewer}>
      <div className={styles['viewer-toolbar']}>
        {canFinal && (
          <div
            className={styles.segmented}
            role="tablist"
            aria-label="보기 전환"
          >
            <button
              className={`${styles.segBtn} ${viewMode === 'editor' ? styles.active : ''}`}
              role="tab"
              aria-selected={viewMode === 'editor'}
              onClick={() => setViewMode('editor')}
            >
              <PencilLine size={14} />
              편집 보기
            </button>
            <button
              className={`${styles.segBtn} ${viewMode === 'final' ? styles.active : ''}`}
              role="tab"
              aria-selected={viewMode === 'final'}
              onClick={() => setViewMode('final')}
            >
              <Eye size={14} />
              완성본 보기
            </button>
          </div>
        )}
        {canFinal && (
          <p className={styles['toolbar-hint']}>
            {viewMode === 'editor'
              ? '칸을 누르면 오른쪽에서 값을 고를 수 있어요.'
              : '내려받을 파일과 같은 모양이에요. 값은 오른쪽 칸 목록에서 고쳐요.'}
          </p>
        )}
      </div>
      <div className={styles.viewerBody}>
        {viewMode === 'editor' ? (
          <DocumentViewer />
        ) : (
          <CompletedView />
        )}
      </div>
    </div>
  );
}
