"use client";

// 개별 칸 카드: 접힘/펼침, 추천값 선택, 직접 입력, 칸 아님
import { useState, useEffect, useRef, useMemo } from 'react';
import { useWorkspace } from '../WorkspaceProvider';
import type { FormField, FieldValue, ProfileItem } from '../../lib/types';
import { fillImage } from '../../lib/client/images';
import { imageUrl } from '../../lib/client/images';
import styles from './FieldCard.module.css';
import { Check, X, Image as ImageIcon, Calendar, Type, MapPin, ChevronDown, Eye } from 'lucide-react';

interface FieldCardProps {
  field: FormField;
  expanded: boolean;
  selected: boolean;
  onToggle: () => void;
  onApply: () => void;
  onExclude: () => void;
}

const STATUS_LABELS: Record<string, string> = {
  auto: '자동 채움',
  needs: '확인 필요',
  manual: '직접 입력 필요',
  done: '완료',
};

const STATUS_DOT: Record<string, string> = {
  auto: 'var(--color-text-muted)',
  needs: 'var(--color-needs-dot)',
  manual: 'var(--color-manual-dot)',
  done: 'var(--color-done-dot)',
};

export default function FieldCard({ field, expanded, selected, onToggle, onApply, onExclude }: FieldCardProps) {
  const { profile, addProfileValue, openModal, demoMode, updateField, setSelectedFieldId, setSelectingCellMode, setSelectedCellId, files, activeFileId } = useWorkspace();
  const [saving, setSaving] = useState(true); // "내 정보에 저장" 체크박스 기본
  const [directText, setDirectText] = useState('');
  const [dateValue, setDateValue] = useState('');
  const [checked, setChecked] = useState(false);
  const [imageSelected, setImageSelected] = useState<string | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // 셀 크기 계산 (슬라이더 범위용, px 환산)
  const activeFile = files.find(f => f.id === activeFileId);
  const cell = activeFile?.doc?.cells[field.target.id];
  const cellWidthPx = cell?.width ? Math.round(cell.width / 75) : 200;
  const cellHeightPx = cell?.height ? Math.round(cell.height / 75) : 150;

  // 초기값 설정
  useEffect(() => {
    if (field.value) {
      if (field.valueType === 'text') setDirectText(field.value.text || '');
      if (field.valueType === 'date' && field.value.date) setDateValue(field.value.date);
      if (field.valueType === 'check') setChecked(field.value.checked || false);
      if (field.valueType === 'image' && field.value.imageId) setImageSelected(field.value.imageId);
    } else {
      setDirectText('');
      setDateValue('');
      setChecked(false);
      setImageSelected(null);
    }
    setSaving(true);
  }, [field.id, field.value, field.valueType]);

  useEffect(() => {
    if (selected && expanded) {
      inputRef.current?.focus();
      const li = inputRef.current?.closest('li');
      if (li) li.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  }, [selected, expanded]);

  const handleApply = async (value?: FieldValue) => {
    let val = value;

    if (!val) {
      if (field.valueType === 'text') {
        const text = directText.trim();
        if (!text) return;
        val = { text };
        if (saving) {
          addProfileValue({
            fieldName: field.name,
            suggestKey: field.suggestKey,
            type: 'text',
            text,
          });
        }
      } else if (field.valueType === 'date') {
        if (!dateValue) return;
        val = { date: dateValue };
      } else if (field.valueType === 'check') {
        val = { checked };
      } else if (field.valueType === 'image') {
        if (!imageSelected) return;
        val = {
          imageId: imageSelected as string,
          imageWidth: field.value?.imageWidth,
          imageX: field.value?.imageX,
          imageY: field.value?.imageY,
        };
        if (saving) {
          const img = await fillImage(imageSelected);
          if (img) {
            addProfileValue({
              fieldName: field.name,
              suggestKey: field.suggestKey,
              type: 'image',
              imageId: imageSelected as string,
            });
          }
        }
      }
    }

    if (val) {
      updateField(field.id, { value: val, status: 'done' });
    }

    onToggle();
    onApply();
  };

  // 값 종류 아이콘
  const valueTypeIcon = () => {
    switch (field.valueType) {
      case 'text': return <Type size={12} />;
      case 'image': return <ImageIcon size={12} />;
      case 'check': return <Check size={12} />;
      case 'date': return <Calendar size={12} />;
      default: return null;
    }
  };

  // 저장된 이미지 목록
  const storedImages = useMemo(
    () => profile.filter((p) => p.type === 'image'),
    [profile],
  );
  const [imageUrls, setImageUrls] = useState<Record<string, string>>({});

  // 이미지 URL 로딩
  useEffect(() => {
    storedImages.forEach((item: ProfileItem) => {
      const id = item.values[0]?.imageId;
      if (!id) return;
      if (imageUrls[id]) return; // 이미 로딩됨
      imageUrl(id).then((url) => {
        if (url && imageUrls[id] !== url) {
          setImageUrls((prev) => ({ ...prev, [id]: url }));
        }
      });
    });
  }, [storedImages, imageUrls]);

  // 선택된 이미지 URL 로딩 (새로 올린 이미지 표시용)
  useEffect(() => {
    if (imageSelected) {
      console.log('imageUrl loading for:', imageSelected);
      imageUrl(imageSelected).then((url) => {
        console.log('imageUrl result for', imageSelected, ':', url);
        if (url) setImageUrls((prev) => ({ ...prev, [imageSelected]: url }));
      });
    }
  }, [imageSelected]);

  const cls = styles.card + ' ' + (expanded ? styles.open : '') + ' ' + (selected ? styles.selected : '');

  return (
    <li className={cls} data-field-id={field.id}>
      {/* 접힘 상태 */}
      <button className={styles.cardHead} onClick={onToggle}>
        <div className={styles.cardLeft}>
          <span className={styles.fieldName}>{field.name}</span>
          {field.valueType !== 'text' && (
            <span className={styles.valueTypeTag}>{valueTypeIcon()}</span>
          )}
        </div>
        <div className={styles.cardRight}>
          {field.value && field.valueType === 'text' && (
            <span className={styles.fieldValue}>{field.value.text}</span>
          )}
          {field.value && field.valueType === 'date' && (
            <span className={styles.fieldValue}>{field.value.date}</span>
          )}
          {field.value && field.valueType === 'image' && field.value.imageId && (
            <span className={styles.fieldValueImage}>
              <img
                src={imageUrls[field.value.imageId] ?? undefined}
                alt="이미지"
                className={styles.fieldValueImageThumb}
              />
            </span>
          )}
          {!field.value && field.valueType !== 'check' && (
            <span className={styles.fieldValuePlaceholder}>값을 입력하세요</span>
          )}
          {field.valueType === 'check' && (
            <span className={styles.fieldValuePlaceholder}>
              {checked ? '체크됨' : '체크 안 됨'}
            </span>
          )}
          <span className={`${styles.statusBadge} ${styles[`status-${field.status}`]}`}>
            <span className={styles.statusDot} style={{ background: STATUS_DOT[field.status] }} />
            {STATUS_LABELS[field.status]}
          </span>
          <ChevronDown size={16} className={`${styles.chevron} ${expanded ? styles.rotated : ''}`} />
        </div>
      </button>

      {/* 펼침 상태 */}
      {expanded && (
        <div className={styles.cardBody}>
          {/* 이유 */}
          {field.reason && (
            <p className={styles.reason}>{field.reason}</p>
          )}

          {/* 이미지 칸 */}
          {field.valueType === 'image' && (
            <div className={styles.imageSection}>
              {/* 현재 필드에 할당된 이미지 */}
              {imageSelected && (
                <div className={styles.imagePreview}>
                  <img
                    src={imageUrls[imageSelected] ?? undefined}
                    alt="선택된 이미지"
                    className={styles.imagePreviewImg}
                  />
                  <span className={styles.imagePreviewLabel}>
                    {imageUrls[imageSelected] ? '이미지 적용됨' : '이미지 로딩 중...'}
                  </span>
                </div>
              )}
              <p className={styles.imageHint}>
                이미지를 고르거나 새로 올려 주세요. 이미지는 이 기기 안에서만 쓰이고, AI에는 보내지 않아요.
              </p>
              <div className={styles.imageGrid}>
                {storedImages.map((item: ProfileItem) => {
                  const v = item.values[0] as { imageId?: string } | undefined;
                  if (!v?.imageId) return null;
                  return (
                    <button
                      key={`${v.imageId}--${item.key}`}
                      className={`${styles.imageChip} ${imageSelected === v.imageId ? styles.imageSelected : ''}`}
                      onClick={() => setImageSelected(v.imageId!)}
                    >
                      <img
                        src={imageUrls[v.imageId] ?? undefined}
                        alt={item.key}
                        className={styles.imageThumb}
                      />
                      <span className={styles.imageLabel}>{item.key}</span>
                    </button>
                  );
                })}
                <button
                  className={styles.imageUploadBtn}
                  onClick={() => {
                    setSelectedFieldId(field.id);
                    openModal('image-upload');
                  }}
                >
                  <ImageIcon size={20} />
                  새 이미지 올리기
                </button>
              </div>
              {/* 너비 조정 */}
              <div className={styles.imageWidthRow}>
                <label className={styles.imageWidthLabel}>
                  <Eye size={13} />
                  너비
                </label>
                <input
                  type="number"
                  className={styles.imageWidthInput}
                  min={1}
                  placeholder="비우면 셀 너비"
                  value={field.value?.imageWidth ?? ''}
                  onChange={(e) => {
                    const raw = e.target.value;
                    if (raw === '') {
                      // 너비만 지우고 위치(imageX, imageY)는 유지
                      if (imageSelected) {
                        updateField(field.id, {
                          value: {
                            imageId: imageSelected as string,
                            imageX: field.value?.imageX,
                            imageY: field.value?.imageY,
                          },
                        });
                      }
                      return;
                    }
                    const n = Number(raw);
                    const w = Number.isFinite(n) && n > 0 ? Math.round(n) : undefined;
                    if (imageSelected) {
                      updateField(field.id, {
                        value: w != null
                          ? { imageId: imageSelected as string, imageWidth: w, imageX: field.value?.imageX, imageY: field.value?.imageY }
                          : { imageId: imageSelected as string, imageX: field.value?.imageX, imageY: field.value?.imageY },
                      });
                    }
                  }}
                />
                <span className={styles.imageWidthUnit}>px</span>
              </div>

              {/* 위치 조정 */}
              <div className={styles.imagePositionRow}>
                <label className={styles.imagePositionToggle}>
                  <input
                    type="checkbox"
                    className={styles.imagePositionCheck}
                    checked={field.value?.imageX != null || field.value?.imageY != null}
                    onChange={(e) => {
                      if (e.target.checked) {
                        // 켤 때: 기존 값 유지 또는 셀 중심(0.5)으로 초기화
                        updateField(field.id, {
                          value: {
                            imageId: imageSelected as string,
                            imageWidth: field.value?.imageWidth,
                            imageX: field.value?.imageX ?? 0.5,
                            imageY: field.value?.imageY ?? 0.5,
                          },
                        });
                      } else {
                        // 끌 때: x,y 제거 (자동 배치로 복귀)
                        updateField(field.id, {
                          value: {
                            imageId: imageSelected as string,
                            imageWidth: field.value?.imageWidth,
                          },
                        });
                      }
                    }}
                  />
                  <span>위치 조정</span>
                  <span className={styles.imagePositionHint}>
                    (문서 내 떠 있는 위치 이동)
                  </span>
                </label>
                {field.value?.imageX != null && field.value?.imageY != null && (
                  <div className={styles.imagePositionInputs}>
                    <div className={styles.imagePositionSliderGroup}>
                      <div className={styles.imagePositionSliderRow}>
                        <label className={styles.imagePositionLabel}>X</label>
                        <input
                          type="range"
                          className={styles.imagePositionSlider}
                          min={0}
                          max={1}
                          step={0.001}
                          value={field.value?.imageX ?? 0.5}
                          onChange={(e) => {
                            updateField(field.id, {
                              value: { imageId: imageSelected as string, imageWidth: field.value?.imageWidth, imageX: Number(e.target.value), imageY: field.value?.imageY ?? 0.5 },
                            });
                          }}
                        />
                        <span className={styles.imagePositionValue}>{Math.round((field.value?.imageX ?? 0.5) * cellWidthPx)}px</span>
                      </div>
                      <div className={styles.imagePositionSliderRow}>
                        <label className={styles.imagePositionLabel}>Y</label>
                        <input
                          type="range"
                          className={styles.imagePositionSlider}
                          min={0}
                          max={1}
                          step={0.001}
                          value={field.value?.imageY ?? 0.5}
                          onChange={(e) => {
                            updateField(field.id, {
                              value: { imageId: imageSelected as string, imageWidth: field.value?.imageWidth, imageX: field.value?.imageX ?? 0.5, imageY: Number(e.target.value) },
                            });
                          }}
                        />
                        <span className={styles.imagePositionValue}>{Math.round((field.value?.imageY ?? 0.5) * cellHeightPx)}px</span>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 직접 입력 */}
          {(field.status === 'manual' || field.status === 'needs' || field.status === 'done' || field.status === 'auto') && field.valueType !== 'image' && (
            <div className={styles.inputSection}>
              {field.valueType === 'text' && (
                <>
                  <textarea
                    ref={inputRef}
                    className={styles.input}
                    placeholder="값을 입력하세요"
                    value={directText}
                    onChange={(e) => setDirectText(e.target.value)}
                    rows={2}
                  />
                  <label className={styles.checkRow}>
                    <input
                      type="checkbox"
                      className={styles.checkbox}
                      checked={saving}
                      onChange={(e) => setSaving(e.target.checked)}
                    />
                    <span>내 정보에 저장</span>
                  </label>
                </>
              )}

              {field.valueType === 'date' && (
                <>
                  <input
                    type="date"
                    className={styles.input}
                    value={dateValue}
                    onChange={(e) => setDateValue(e.target.value)}
                  />
                  <label className={styles.checkRow}>
                    <input
                      type="checkbox"
                      className={styles.checkbox}
                      checked={saving}
                      onChange={(e) => setSaving(e.target.checked)}
                    />
                    <span>내 정보에 저장</span>
                  </label>
                </>
              )}

              {field.valueType === 'check' && (
                <label className={styles.checkRow}>
                  <input
                    type="checkbox"
                    className={styles.checkbox}
                    checked={checked}
                    onChange={(e) => setChecked(e.target.checked)}
                  />
                  <span>동의합니다</span>
                </label>
              )}
            </div>
          )}

          {/* 추천값 칩 (확인 필요일 때) */}
          {field.status === 'needs' && field.candidates.length > 0 && field.valueType !== 'image' && (
            <div className={styles.chipSection}>
              <p className={styles.chipHint}>골라 주세요</p>
              <div className={styles.chipGrid}>
                {field.candidates.map((c) => (
                  <button
                    key={c.valueId}
                    className={styles.chip}
                    onClick={() => {
                      let value: FieldValue | undefined;

                      if (field.valueType === 'text') {
                        value = { text: c.text || '' };
                      } else if (field.valueType === 'date') {
                        value = { date: c.text || '' };
                      }

                      if (value) {
                        handleApply(value);
                      } else {
                        onToggle();
                      }
                    }}
                  >
                    {c.key !== field.suggestKey && c.key ? (
                      <span className={styles.chipKey}>{c.key} · </span>
                    ) : null}
                    {c.text}
                  </button>
                ))}
                <button className={`${styles.chip} ${styles.chipDashed}`} onClick={onToggle}>
                  직접 입력
                </button>
              </div>
            </div>
          )}

          {/* 하단 버튼 */}
          <div className={styles.cardFoot}>
            <button className={styles.excludeBtn} onClick={onExclude}>
              <X size={14} />
              칸 아님
            </button>
            <button
              className={styles.applyBtn}
              onClick={() => handleApply()}
              disabled={
                (field.valueType === 'text' && !directText.trim()) ||
                (field.valueType === 'date' && !dateValue) ||
                (field.valueType === 'check' && !checked) ||
                (field.valueType === 'image' && !imageSelected)
              }
            >
              <Eye size={14} />
              문서에 적용
            </button>
          </div>
        </div>
      )}
    </li>
  );
}
