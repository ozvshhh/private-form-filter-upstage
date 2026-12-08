'use client';

import { useState, useCallback } from 'react';
import type { FieldValueType, TargetKind } from '../../lib/types';

interface AddFieldPopoverProps {
  cellId: string;
  name: string;
  type: FieldValueType;
  kind?: TargetKind;
  onNameChange: (name: string) => void;
  onLabelTextChange: (labelText: string) => void;
  onCreate: (name: string, type: FieldValueType, labelText: string) => void;
  onClose: () => void;
  position?: { top: number; left: number } | null;
}

export default function AddFieldPopover({
  cellId,
  name,
  type,
  kind,
  onNameChange,
  onLabelTextChange,
  onCreate,
  onClose,
  position,
}: AddFieldPopoverProps) {
  const [selectedType, setSelectedType] = useState<FieldValueType>(type);
  const [labelText, setLabelText] = useState('');
  const types: { type: FieldValueType; label: string }[] = [
    { type: 'text', label: '텍스트' },
    { type: 'image', label: '이미지' },
    { type: 'check', label: '체크' },
    { type: 'date', label: '날짜' },
  ];

  return (
    <div className="popover" style={position ? { position: 'fixed', top: position.top, left: position.left } : {}}>
      <div className="popover-title">이 셀을 칸으로 추가</div>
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
      <button className="btn btn-primary add-field-btn" onClick={() => onCreate(name, selectedType, labelText)}>
        칸으로 추가
      </button>
      <button className="btn-text popover-close" onClick={onClose}>
        닫기
      </button>
    </div>
  );
}
