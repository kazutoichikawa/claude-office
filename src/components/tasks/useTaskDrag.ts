import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import { resized, type Span } from '@/domain/taskPlan';

/** つかんだもの：バーの移動、バーの端、日程の無いタスクの行（期間を引く） */
export type Grab = { kind: 'move' | 'start' | 'end'; taskId: string; span: Span } | { kind: 'draw'; taskId: string };

/** いま放したらこの期間になる */
export interface Drop { grab: Grab; span: Span }

/** これだけ動かしたらドラッグ（それまではクリック） */
const DRAG_FROM = 4;
/** 端に近づいたら横に送る範囲と、1回に送る量（px） */
const EDGE = 36;
const STEP = 12;

interface Options {
  /** 横に動くタイムラインの枠 */
  scroller: RefObject<HTMLElement | null>;
  /** 画面の横位置 → 日 */
  dayAt: (clientX: number) => number;
  /** 左に貼り付いているタスクの列の幅 */
  labelWidth: number;
  onClick: (grab: Grab, day: number) => void;
  onDrop: (drop: Drop) => void;
}

/** タイムラインのドラッグ。動かしているあいだは drop に行き先を入れ、放したら onDrop、Esc でやめる */
export function useTaskDrag(options: Options) {
  const opt = useRef(options);
  opt.current = options;
  const [drop, setDrop] = useState<Drop | null>(null);
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);

  const begin = (e: ReactPointerEvent, grab: Grab) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    stop.current?.();
    const from = { x: e.clientX, y: e.clientY, day: opt.current.dayAt(e.clientX) };
    let x = e.clientX;
    let current: Drop | null = null;

    const update = () => {
      const day = opt.current.dayAt(x);
      const by = day - from.day;
      const span =
        grab.kind === 'draw'
          ? { start: Math.min(from.day, day), end: Math.max(from.day, day) }
          : grab.kind === 'move'
            ? { start: grab.span.start + by, end: grab.span.end + by }
            : resized(grab.span, grab.kind, day);
      current = { grab, span };
      setDrop(current);
    };

    let moving = false;
    let timer = 0;
    const scroll = () => {
      const el = opt.current.scroller.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const dx = x < r.left + opt.current.labelWidth + EDGE ? -STEP : x > r.right - EDGE ? STEP : 0;
      if (!dx) return;
      el.scrollBy(dx, 0);
      update();
    };
    const onMove = (ev: PointerEvent) => {
      x = ev.clientX;
      if (!moving) {
        if (Math.hypot(x - from.x, ev.clientY - from.y) < DRAG_FROM) return;
        moving = true;
        timer = window.setInterval(scroll, 30);
      }
      update();
    };
    const end = () => {
      clearInterval(timer);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', end);
      window.removeEventListener('blur', end);
      window.removeEventListener('keydown', onKey, true);
      stop.current = null;
      setDrop(null);
    };
    const onUp = () => {
      end();
      if (!moving) opt.current.onClick(grab, from.day);
      else if (current) opt.current.onDrop(current);
    };
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape') return;
      ev.preventDefault();
      ev.stopPropagation();
      end();
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', end);
    window.addEventListener('blur', end);
    window.addEventListener('keydown', onKey, true);
    stop.current = end;
  };

  return { drop, begin };
}
