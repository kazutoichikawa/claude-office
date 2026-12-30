import { useRef, useState } from 'react';

/** ドラッグで決めた大きさ（px）を、このブラウザ（アプリ）に覚えておく。null は「決めていない＝いつもの大きさ」 */
export function useStoredSize(key: string): [number | null, (px: number | null) => void] {
  const storageKey = `claude-company:${key}`;
  const [size, setSize] = useState<number | null>(() => {
    try {
      const v = Number(localStorage.getItem(storageKey));
      return Number.isFinite(v) && v > 0 ? v : null;
    } catch {
      return null; // 保存が使えない環境では、開くたびにいつもの大きさ
    }
  });
  const save = (px: number | null) => {
    setSize(px);
    try {
      if (px === null) localStorage.removeItem(storageKey);
      else localStorage.setItem(storageKey, String(Math.round(px)));
    } catch {
      // 覚えられなくても、大きさは変わったままにする
    }
  };
  return [size, save];
}

const KEY_STEP = 16;

/**
 * 枠の境目のつまみ。ドラッグ（または矢印キー）で大きさを変え、ダブルクリックでいつもの大きさに戻す。
 * axis：x＝左右に動かす / y＝上下に動かす。grow：右・下へ動かしたときに大きくなるなら 1、小さくなるなら -1
 */
export function ResizeHandle(o: {
  axis: 'x' | 'y';
  grow: 1 | -1;
  label: string;
  min: number;
  /** 決めた大きさ（決めていなければ null） */
  value: number | null;
  /** 今の大きさ（px）と、いま許せる上限（px） */
  measure: () => { size: number; max: number };
  onResize: (px: number | null) => void;
}) {
  const drag = useRef<{ from: number; size: number } | null>(null);
  const pos = (e: { clientX: number; clientY: number }) => (o.axis === 'x' ? e.clientX + window.scrollX : e.clientY + window.scrollY);
  const resize = (px: number) => o.onResize(Math.round(Math.max(o.min, Math.min(o.measure().max, px))));
  const [back, forward] = o.axis === 'x' ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown'];

  return (
    // biome-ignore lint/a11y/useSemanticElements: 動かせる仕切り（separator）。hr は中身を持てず、つまみの印を置けない
    <div
      className={`rsz ${o.axis}`}
      role="separator"
      tabIndex={0}
      aria-label={o.label}
      aria-orientation={o.axis === 'x' ? 'vertical' : 'horizontal'}
      aria-valuenow={o.value ?? undefined}
      title={`${o.label}（ドラッグ。ダブルクリックで元に戻す）`}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { from: pos(e), size: o.measure().size };
      }}
      onPointerMove={(e) => {
        if (drag.current) resize(drag.current.size + (pos(e) - drag.current.from) * o.grow);
      }}
      onLostPointerCapture={() => {
        drag.current = null;
      }}
      onDoubleClick={() => o.onResize(null)}
      onKeyDown={(e) => {
        const dir = e.key === forward ? 1 : e.key === back ? -1 : 0;
        if (!dir) return;
        e.preventDefault();
        resize(o.measure().size + dir * o.grow * KEY_STEP);
      }}
    >
      <i className="rszgrip" />
    </div>
  );
}
