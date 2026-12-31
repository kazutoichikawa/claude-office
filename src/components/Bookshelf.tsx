import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import { useApp } from '@/app/AppContext';
import { ShelfBody } from '@/components/ShelfBody';
import { UntilClosedScope } from '@/components/dialogs/Modal';

const GAP = 8;

/** 部屋の本棚のボタン（閉じたときにフォーカスを戻す先・開くときの位置の基準） */
function shelfButton(zoneId: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`.shelf[data-zone-id="${CSS.escape(zoneId)}"]`);
}

/**
 * 部署の本棚パネル。部屋の本棚を押すとそばに浮かぶ（モーダルにしない）。
 * 中身（資料の一覧・追加・編集・削除）は ShelfBody。見出しをつかんで動かせ、×・Esc・パネルの外を押すと閉じる（資料を書いているあいだは、外を押しても閉じない）。
 * 同時に開くのは1つで、別の部署の本棚を押すと中身が入れ替わる（位置はそのまま）。
 * 開閉はストアの bookshelf、位置とドラッグはこのコンポーネントの state で持つ。
 */
export function Bookshelf() {
  const { state, dispatch } = useApp();
  const open = state.bookshelf;
  const zoneId = open?.zoneId ?? null;
  const dept = zoneId ? state.departments.find((d) => d.id === zoneId) : undefined;
  const visible = !!dept;

  const panelRef = useRef<HTMLElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: GAP, top: GAP });
  /** 直前の描画で開いていたか（開いたままの入れ替えでは動かさない） */
  const wasOpen = useRef(false);
  const drag = useRef<{ dx: number; dy: number; pointerId: number } | null>(null);

  /** 画面の中に収めた位置 */
  const clamp = (left: number, top: number) => {
    const panel = panelRef.current;
    const w = panel?.offsetWidth ?? 0;
    const h = panel?.offsetHeight ?? 0;
    return {
      left: Math.min(Math.max(GAP, left), Math.max(GAP, window.innerWidth - w - GAP)),
      top: Math.min(Math.max(GAP, top), Math.max(GAP, window.innerHeight - h - GAP)),
    };
  };

  // 開いたら本棚のボタンの右（入らなければ左）に出す（フォーカスは ShelfBody が動かす）
  // biome-ignore lint/correctness/useExhaustiveDependencies: open が変わる（本棚が押される）たびに動かす。clamp は ref を読むだけ
  useLayoutEffect(() => {
    const panel = panelRef.current;
    if (!visible || !open || !panel) {
      wasOpen.current = false;
      return;
    }
    if (!wasOpen.current) {
      const btn = shelfButton(open.zoneId);
      const a = btn?.getBoundingClientRect() ?? { left: open.anchor.x, right: open.anchor.x, top: open.anchor.y };
      const w = panel.offsetWidth;
      let left = a.right + GAP;
      if (left + w > window.innerWidth - GAP) left = a.left - GAP - w;
      setPos(clamp(left, a.top));
    }
    wasOpen.current = true;
    // open が変わる（本棚が押される）たびに。clamp は ref を読むだけ
  }, [open, visible]);

  // 中身が入れ替わって高さが変わっても、画面の中に収める
  // biome-ignore lint/correctness/useExhaustiveDependencies: 開くたびに見張る。clamp は ref を読むだけ
  useEffect(() => {
    const panel = panelRef.current;
    if (!visible || !panel) return;
    const ro = new ResizeObserver(() => setPos((p) => clamp(p.left, p.top)));
    ro.observe(panel);
    return () => ro.disconnect();
  }, [visible]);

  // 部署が無くなったら閉じる
  useEffect(() => {
    if (zoneId && !dept) dispatch({ type: 'bookshelf/close' });
  }, [zoneId, dept, dispatch]);

  // パネルの外を押したら閉じる。本棚のボタンは除く（別の部署なら入れ替え、同じ部署なら閉じるのを、ボタン側でする）
  useEffect(() => {
    if (!visible) return;
    const onDown = (e: globalThis.PointerEvent) => {
      const target = e.target as Element;
      if (panelRef.current?.contains(target) || target.closest('.shelf')) return;
      if (panelRef.current?.querySelector('form')) return; // 書きかけを消さない
      dispatch({ type: 'bookshelf/close' });
    };
    window.addEventListener('pointerdown', onDown, true);
    return () => window.removeEventListener('pointerdown', onDown, true);
  }, [visible, dispatch]);

  const close = () => {
    const hadFocus = !!panelRef.current?.contains(document.activeElement);
    dispatch({ type: 'bookshelf/close' });
    if (hadFocus && zoneId) shelfButton(zoneId)?.focus();
  };

  // 見出しをつかんで動かす（× ボタンの上では始めない）
  const onPointerDown = (e: PointerEvent<HTMLElement>) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('button')) return;
    const panel = panelRef.current;
    if (!panel) return;
    e.preventDefault();
    const start = panel.getBoundingClientRect();
    drag.current = { dx: e.clientX - start.left, dy: e.clientY - start.top, pointerId: e.pointerId };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: PointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d || d.pointerId !== e.pointerId) return;
    setPos(clamp(e.clientX - d.dx, e.clientY - d.dy));
  };
  const endDrag = (e: PointerEvent<HTMLElement>) => {
    if (drag.current?.pointerId === e.pointerId) drag.current = null;
  };

  return (
    <section
      ref={panelRef}
      className="shelfp"
      role="dialog"
      aria-modal="false"
      aria-labelledby="shelfp-title"
      hidden={!visible}
      tabIndex={-1}
      style={{ left: `${pos.left}px`, top: `${pos.top}px`, ...(dept ? { '--zc': dept.color } : {}) } as CSSProperties}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          close();
        }
      }}
    >
      <header className="shelfph" onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={endDrag} onPointerCancel={endDrag}>
        <h2 className="shelfpt" id="shelfp-title">
          {dept ? `📚 ${dept.name}の本棚` : ''}
        </h2>
        <button type="button" className="shelfpx" aria-label="本棚を閉じる" onClick={close}>
          ×
        </button>
      </header>
      {dept && (
        <UntilClosedScope key={dept.id}>
          <ShelfBody zoneId={dept.id} />
        </UntilClosedScope>
      )}
    </section>
  );
}
