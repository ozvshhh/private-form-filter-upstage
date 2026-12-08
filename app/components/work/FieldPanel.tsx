"use client";

// 칸 목록 panel: 진행률 · 필터 · 칸 카드
import { useWorkspace } from '../WorkspaceProvider';
import styles from './FieldPanel.module.css';
import FieldCard from './FieldCard';
import { AlertCircle, RefreshCw, ChevronDown, Image as ImageIcon } from 'lucide-react';
import { useState, useEffect } from 'react';

export default function FieldPanel() {
  const { fields, activeFileId, selectedFieldId, updateField, excludeField, openModal, demoMode } = useWorkspace();
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | 'needs' | 'manual'>('all');

  useEffect(() => {
    console.log('[FP] selectedFieldId 변경:', selectedFieldId);
    if (selectedFieldId) {
      setExpandedId(selectedFieldId);
    }
  }, [selectedFieldId]);

  // 카드 열림(expandedId) 후 스크롤 + input 포커스
  useEffect(() => {
    console.log('[FP] expandedId 변경:', expandedId);
    if (expandedId) {
      requestAnimationFrame(() => {
        const card = document.querySelector(`li[data-field-id="${expandedId}"]`);
        console.log('[FP] 스크롤 시도:', { expandedId, cardFound: !!card });
        if (card) {
          card.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
          const input = card.querySelector<HTMLTextAreaElement | HTMLInputElement>('textarea, input[type="text"], input[type="number"]');
          console.log('[FP] 포커스 시도:', { inputFound: !!input, inputTag: input?.tagName, inputType: input?.type });
          if (input) {
            if (document.activeElement !== input) {
              input.focus();
              console.log('[FP] 포커스 직후 activeElement:', document.activeElement === input ? 'input' : '다른요소');
            }
            // 커서 끝을 보장 (textarea, text input) — 포커스·렌더링 완료 후 지연 실행
            setTimeout(() => {
              console.log('[FP] setSelectionRange 시도:', {
                activeElement: document.activeElement === input ? 'input' : '다른요소',
                hasMethod: 'setSelectionRange' in input,
                valueLength: input?.value.length,
              });
              if (document.activeElement === input && 'setSelectionRange' in input) {
                try {
                  input.setSelectionRange(input.value.length, input.value.length);
                  console.log('[FP] setSelectionRange 호출 완료');
                } catch (e) {
                  console.log('[FP] setSelectionRange 실패:', e instanceof Error ? e.message : String(e));
                }
              }
            }, 50);
            console.log('[FP] 포커스/커서 처리 시작');
          }
        }
      });
    }
  }, [expandedId]);

  // 활성 파일 없을 때도 훅 순서 유지를 위해 여기서 정의
  const activeFields = fields.filter((f) => !f.excluded);
  const unresolved = activeFields.filter((f) => f.status === 'needs' || f.status === 'manual');
  const done = activeFields.filter((f) => f.status === 'done');
  const total = activeFields.length;

  const [progress, setProgress] = useState(0);
  useEffect(() => {
    setProgress(total > 0 ? Math.round((done.length / total) * 100) : 0);
  }, [done.length, total]);

  if (!activeFileId) {
    return (
      <div className={styles.panel}>
        <div className={styles.emptyState}>
          <p>작업할 파일을 선택해 주세요</p>
        </div>
      </div>
    );
  }

  const filteredFields = filter === 'all'
    ? activeFields
    : activeFields.filter((f) => f.status === filter);

  const nextUnresolved = unresolved[0];

  return (
    <div className={styles.panel}>
      {/* 머리 */}
      <div className={styles.head}>
        <div className={styles.headTop}>
          <h2 className={styles.title}>칸 목록</h2>
          <div className={styles.progressRow}>
            <span className={`${styles.count} ${styles[statusClass('done')]}`}>{done.length}</span>
            <span className={styles.countSep}>/</span>
            <span className={`${styles.count} ${styles[statusClass('done')]}`}>{total}</span>
          </div>
        </div>
        <div className={styles.progressBar}>
          <div className={styles.progressFill} style={{ width: `${progress}%` }} />
        </div>
        <div className={styles.headBottom}>
          <div className={styles.filterGroup}>
            <button
              className={`${styles.filterBtn} ${filter === 'all' ? styles.filterActive : ''}`}
              onClick={() => setFilter('all')}
            >
              전체
            </button>
            <button
              className={`${styles.filterBtn} ${filter === 'needs' ? styles.filterActive : ''}`}
              onClick={() => setFilter('needs')}
            >
              확인 필요
            </button>
            <button
              className={`${styles.filterBtn} ${filter === 'manual' ? styles.filterActive : ''}`}
              onClick={() => setFilter('manual')}
            >
              직접 입력
            </button>
          </div>
          <button className={styles.imageAddHeaderBtn} onClick={() => openModal('image-upload')}>
            <ImageIcon size={14} />
            이미지 추가
          </button>
          {nextUnresolved && (
            <button className={styles.nextBtn} onClick={() => setExpandedId(nextUnresolved.id)}>
              <ChevronDown size={14} />
              다음 확인할 칸
            </button>
          )}
        </div>
      </div>

      {/* AI 실패 띠 */}
      {demoMode && (
        <div className={styles.banner}>
          <span>체험 모드입니다. 예시 프로필이 사용돼요.</span>
        </div>
      )}

      {/* 처리 단계 */}
      <div className={styles.steps}>
        <div className={styles.stepItem}>
          <span className={styles.stepNum}>1</span>
          <span className={styles.stepLabel}>양식 올리기</span>
          <span className={styles.stepStatus}>완료</span>
        </div>
        <div className={styles.stepItem}>
          <span className={styles.stepNum}>2</span>
          <span className={styles.stepLabel}>칸 찾기</span>
          <span className={styles.stepStatus}>완료</span>
        </div>
        <div className={styles.stepItem}>
          <span className={styles.stepNum}>3</span>
          <span className={styles.stepLabel}>키 추천</span>
          <span className={styles.stepStatus}>완료</span>
        </div>
      </div>

      {/* 칸 카드 리스트 */}
      <ul className={styles.fieldList}>
        {filteredFields.map((field) => (
          <FieldCard
            key={field.id}
            field={field}
            expanded={expandedId === field.id}
            selected={selectedFieldId === field.id}
            onToggle={() => setExpandedId(expandedId === field.id ? null : field.id)}
            onApply={() => {}}
            onExclude={() => excludeField(field.id)}
          />
        ))}
        {filteredFields.length === 0 && (
          <li className={styles.emptyList}>
            <span>{filter === 'all' ? '칸이 없어요' : '해당 상태의 칸이 없어요'}</span>
          </li>
        )}
      </ul>
    </div>
  );
}

function statusClass(status: string): string {
  if (status === 'needs') return 'needs';
  if (status === 'manual') return 'manual';
  if (status === 'done') return 'done';
  return 'auto';
}
