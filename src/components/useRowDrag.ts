import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';

/** これだけ動かしたらドラッグ（それまでに離せばクリック） */
const DRAG_FROM = 5;
/** 行からこれより離れたら、差し込まない（px） */
const REACH = 40;
/** 一覧の上下の端からこの幅（px）に入ったら、その向きに送る。1フレームに送る量 */
const EDGE = 24;
const EDGE_SPEED = 5;

/** ドラッグしている行と、差し込む先の行（同じ部署の中だけ。離れていれば null） */
export interface RowDrag {
  agentId: string;
  over: string | null;
  after: boolean;
}

/** 一覧の行（data-agent-id）をドラッグして、同じまとまり（section）の中で並び替える。離すと drop を呼ぶ。Esc でやめる */
export function useRowDrag(listRef: RefObject<HTMLElement | null>, drop: (agentId: string, over: string, after: boolean) => void) {
  const [drag, setDrag] = useState<RowDrag | null>(null);
  const latest = useRef(drop);
  latest.current = drop;
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);

  const press = (e: ReactPointerEvent<HTMLElement>, agentId: string) => {
    // control + クリックは右クリック
    if (e.button !== 0 || e.ctrlKey) return;
    stop.current?.();
    const section = e.currentTarget.closest('section');
    const scroller = listRef.current?.parentElement;
    const from = { x: e.clientX, y: e.clientY };
    const at = { ...from };
    let now: RowDrag | null = null;
    let frame = 0;
    const ac = new AbortController();
    const { signal } = ac;

    /** いちばん近い行の、上半分なら前、下半分なら後ろ */
    const locate = () => {
      let best = { far: REACH, over: null as string | null, after: false };
      for (const row of section?.querySelectorAll<HTMLElement>('[data-agent-id]') ?? []) {
        const r = row.getBoundingClientRect();
        const far = Math.hypot(Math.max(r.left - at.x, 0, at.x - r.right), Math.max(r.top - at.y, 0, at.y - r.bottom));
        if (far < best.far) best = { far, over: row.dataset.agentId ?? null, after: at.y > r.top + r.height / 2 };
      }
      if (now?.over === best.over && now.after === best.after) return;
      now = { agentId, over: best.over, after: best.after };
      setDrag(now);
    };
    const follow = () => {
      const r = scroller?.getBoundingClientRect();
      if (scroller && r) {
        if (at.y < r.top + EDGE) scroller.scrollTop -= EDGE_SPEED;
        else if (at.y > r.bottom - EDGE) scroller.scrollTop += EDGE_SPEED;
      }
      locate();
      frame = requestAnimationFrame(follow);
    };
    const finish = () => {
      ac.abort();
      cancelAnimationFrame(frame);
      document.body.style.cursor = '';
      stop.current = null;
      setDrag(null);
    };
    stop.current = finish;
    /** 離したあとに届くクリックで、セッションを開かないようにする */
    const swallowClick = () => {
      const eat = (c: MouseEvent) => {
        c.preventDefault();
        c.stopPropagation();
      };
      window.addEventListener('click', eat, { capture: true, once: true });
      setTimeout(() => window.removeEventListener('click', eat, { capture: true }));
    };

    window.addEventListener('pointermove', (m) => {
      at.x = m.clientX;
      at.y = m.clientY;
      if (now || Math.hypot(at.x - from.x, at.y - from.y) < DRAG_FROM) return;
      document.body.style.cursor = 'grabbing';
      follow();
    }, { signal });
    window.addEventListener('pointerup', () => {
      const last = now;
      finish();
      if (!last) return;
      swallowClick();
      if (last.over && last.over !== agentId) latest.current(agentId, last.over, last.after);
    }, { signal });
    window.addEventListener('pointercancel', finish, { signal });
    window.addEventListener('blur', finish, { signal });
    window.addEventListener('keydown', (k) => {
      if (k.key !== 'Escape' || !now) return;
      k.preventDefault();
      finish();
      // ボタンはまだ押されている。離したときのクリックも捨てる
      window.addEventListener('pointerup', swallowClick, { once: true });
    }, { signal });
  };

  return { drag, press };
}
