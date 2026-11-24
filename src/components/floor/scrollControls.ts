import type { OfficeScene } from '../../game/scenes/OfficeScene';

/**
 * オフィスの表示枠を、マウスホイールとトラックパッドで動かす・拡大縮小する。
 * - 縦スクロール＝上下、横スクロール（または Shift＋ホイール）＝左右
 * - 表示枠が端まで来たら、残りの量でそのままページ全体をスクロールする（途中で止まらずにつながる）
 * - ピンチ／Ctrl（⌘）＋ホイール＝カーソル位置を中心に拡大縮小（ブラウザの拡大縮小は止める）
 *
 * 戻り値を呼ぶと受け付けをやめる（コンポーネントのアンマウント用）。
 */
export function attachScrollControls(wrap: HTMLElement, scene: OfficeScene): () => void {
  const ac = new AbortController();
  const { signal } = ac;

  /** 画面上の位置 → 表示枠の中の位置（0〜1） */
  const anchor = (clientX: number, clientY: number) => {
    const canvas = wrap.querySelector('canvas');
    if (!canvas) return { fx: 0.5, fy: 0.5 };
    const r = canvas.getBoundingClientRect();
    const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
    return { fx: clamp01((clientX - r.left) / r.width), fy: clamp01((clientY - r.top) / r.height) };
  };

  wrap.addEventListener(
    'wheel',
    (e) => {
      const canvas = wrap.querySelector('canvas');
      if (!canvas?.clientWidth) return;
      let dx = e.deltaX;
      let dy = e.deltaY;
      if (e.deltaMode === 1) {
        dx *= 16;
        dy *= 16;
      } else if (e.deltaMode === 2) {
        dx *= wrap.clientWidth;
        dy *= wrap.clientHeight;
      }

      if (e.ctrlKey || e.metaKey) {
        // トラックパッドのピンチは ctrlKey 付きの細かいホイールとして届く。マウスの1段は大きいので上限を設ける
        e.preventDefault();
        const step = Math.max(-50, Math.min(50, dy));
        const { fx, fy } = anchor(e.clientX, e.clientY);
        scene.zoomTo(scene.zoom * Math.exp(-step * 0.01), fx, fy);
        return;
      }

      // 画面の px → オフィスのドット
      const scale = (canvas.clientWidth / scene.world.view.width) * scene.zoom;
      if (e.shiftKey && dx === 0) [dx, dy] = [dy, 0];
      const moved = scene.scrollBy(dx / scale, dy / scale);
      // 表示枠で使い切れなかった分（端に着いた残り）は、同じイベントのうちにページへ回す。
      // ブラウザ任せにすると、ひと続きのスクロール（慣性を含む）が表示枠に固定されたままページが動かないので、自分で動かす
      e.preventDefault();
      const restX = dx - moved.dx * scale;
      const restY = dy - moved.dy * scale;
      if (Math.abs(restX) >= 0.5 || Math.abs(restY) >= 0.5) window.scrollBy({ left: restX, top: restY, behavior: 'instant' });
    },
    { passive: false, signal },
  );

  // Safari のピンチは wheel ではなく gesture イベントで届く
  type GestureEvent = UIEvent & { scale: number; clientX: number; clientY: number };
  let startZoom = 1;
  wrap.addEventListener(
    'gesturestart',
    (e) => {
      e.preventDefault();
      startZoom = scene.zoom;
    },
    { signal },
  );
  wrap.addEventListener(
    'gesturechange',
    (e) => {
      e.preventDefault();
      const g = e as GestureEvent;
      const { fx, fy } = anchor(g.clientX, g.clientY);
      scene.zoomTo(startZoom * g.scale, fx, fy);
    },
    { signal },
  );
  wrap.addEventListener('gestureend', (e) => e.preventDefault(), { signal });

  return () => ac.abort();
}
