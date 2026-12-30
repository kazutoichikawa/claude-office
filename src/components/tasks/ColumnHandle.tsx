import { useRef } from 'react';

const KEY_STEP = 16;

interface Props {
  /** 幅を変える欄の名前 */
  label: string;
  /** つまみの位置（欄の右端） */
  left: number;
  height: number;
  /** いまの幅 */
  width: number;
  onChange: (width: number) => void;
  onReset: () => void;
}

/** 欄の右の境目のつまみ。ドラッグ（または左右の矢印キー）で幅を変え、ダブルクリックではじめの幅に戻す */
export function ColumnHandle({ label, left, height, width, onChange, onReset }: Props) {
  const drag = useRef<{ x: number; width: number } | null>(null);
  return (
    // biome-ignore lint/a11y/useSemanticElements: 動かせる仕切り（separator）。hr では、行の上まで伸びるつまみにできない
    <div
      className="tkresize"
      role="separator"
      tabIndex={0}
      aria-label={`${label}の欄の幅を変える`}
      aria-orientation="vertical"
      aria-valuenow={Math.round(width)}
      title={`ドラッグで${label}の欄の幅を変える（ダブルクリックで元に戻す）`}
      style={{ left, height }}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { x: e.clientX, width };
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (d && e.clientX !== d.x) onChange(d.width + e.clientX - d.x);
      }}
      onLostPointerCapture={() => {
        drag.current = null;
      }}
      onDoubleClick={onReset}
      onKeyDown={(e) => {
        const dir = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
        if (!dir) return;
        e.preventDefault();
        onChange(width + dir * KEY_STEP);
      }}
    />
  );
}
