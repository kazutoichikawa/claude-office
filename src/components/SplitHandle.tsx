import { useRef } from 'react';
import { useApp } from '@/app/AppContext';

const KEY_STEP = 16;
/** これだけ動かしたらドラッグ（ただのクリックで高さを固定しない） */
const DRAG_FROM = 3;

/**
 * オフィスと連携セッションの一覧の境目のつまみ。ドラッグ（または上下の矢印キー）で、オフィスの高さを変える。
 * 一覧は残りの高さになり、入りきらない分は枠の中でスクロールする。ダブルクリックで自動の高さに戻す
 */
export function SplitHandle() {
  const { state, dispatch } = useApp();
  const drag = useRef<{ y: number; height: number; moved: boolean } | null>(null);
  const now = () => document.querySelector('.stage')?.getBoundingClientRect().height ?? 0;
  const set = (height: number | null) => dispatch({ type: 'floor/office-height', height });

  return (
    // biome-ignore lint/a11y/useSemanticElements: 動かせる仕切り（separator）。hr は中身を持てず、つまみの印を置けない
    <div
      className="split"
      role="separator"
      tabIndex={0}
      aria-label="オフィスと一覧の高さを変える"
      aria-orientation="horizontal"
      aria-valuenow={Math.round(state.officeHeight ?? state.floorSize.height)}
      title="ドラッグでオフィスと一覧の高さを変える（ダブルクリックで自動に戻す）"
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { y: e.clientY + window.scrollY, height: now(), moved: false };
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        const dy = e.clientY + window.scrollY - d.y;
        if (!d.moved && Math.abs(dy) < DRAG_FROM) return;
        d.moved = true;
        set(d.height + dy);
      }}
      onLostPointerCapture={() => {
        drag.current = null;
      }}
      onDoubleClick={() => set(null)}
      onKeyDown={(e) => {
        const dir = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
        if (!dir) return;
        e.preventDefault();
        set(now() + dir * KEY_STEP);
      }}
    >
      <i className="splitgrip" />
    </div>
  );
}
