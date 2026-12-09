'use client';

import { useState, useEffect, useRef } from 'react';
import type { FieldValueType, TargetKind } from '../../lib/types';

interface AddFieldPopoverProps {
  cellId: string;
  name: string;
  type: FieldValueType;
  kind?: TargetKind;
  labelText: string;
  onNameChange: (name: string) => void;
  onLabelTextChange: (labelText: string) => void;
  onCreate: (name: string, type: FieldValueType, labelText: string, selectedKind: TargetKind) => void;
  onClose: () => void;
  position?: { top: number; left: number } | null;
  popoverType?: 'button' | 'cell';
}

const POPOVER_TYPES: Record<'button' | 'cell', { type: FieldValueType; label: string }[]> = {
  button: [
    { type: 'text', label: '라벨 뒤 글자' },
    { type: 'date', label: '날짜' },
  ],
  cell: [
    { type: 'text', label: '텍스트' },
    { type: 'image', label: '이미지' },
    { type: 'check', label: '체크' },
    { type: 'date', label: '날짜' },
  ],
};

const POPOVER_TITLES: Record<'button' | 'cell', string> = {
  button: '이 셀에 칸 추가',
  cell: '빈 셀에 칸 추가',
};

export default function AddFieldPopover({
  cellId,
  name,
  type,
  kind,
  labelText,
  onNameChange,
  onLabelTextChange,
  onCreate,
  onClose,
  position,
  popoverType = 'button',
}: AddFieldPopoverProps) {
  const [selectedType, setSelectedType] = useState<FieldValueType>(type);
  const prevLabelText = useRef(labelText);

  useEffect(() => {
    if (labelText !== prevLabelText.current) {
      prevLabelText.current = labelText;
    }
  }, [labelText]);

  const selectedKind: TargetKind = selectedType === 'date' ? 'date-pattern' : (kind || 'cell-after-label');

  const types = POPOVER_TYPES[popoverType];
  const title = POPOVER_TITLES[popoverType];

  return (
    <div className="popover" style={position ? { position: 'fixed', top: position.top, left: position.left } : {}}>
      <div className="popover-title">{title}</div>
      <input
        type="text"
        placeholder="칸 이름"
        className="input"
        value={name}
        onChange={(e) => onNameChange(e.target.value)}
        autoFocus
      />
      <div className="chips">
        {types.map((t) => (
          <button
            key={t.type}
            className={`chip field-type-chip${selectedType === t.type ? ' selected' : ''}`}
            data-type={t.type}
            onClick={() => setSelectedType(t.type)}
          >
            {t.label}
          </button>
        ))}
      </div>
      <input
        type="text"
        placeholder="라벨 텍스트 (예: 신청인 :)"
        className="input"
        value={labelText}
        onChange={(e) => onLabelTextChange(e.target.value)}
      />
      <button className="btn btn-primary add-field-btn" onClick={() => onCreate(name, selectedType, labelText, selectedKind)}>
        칸으로 추가
      </button>
      <button className="btn-text popover-close" onClick={onClose}>
        닫기
      </button>
    </div>
  );
}
