import type { OfficeScene } from '../game/scenes/OfficeScene';

/**
 * オフィスの表示枠を、マウスホイールとトラックパッド（2本指スワイプ）で動かす。
 * - 縦スクロール＝上下、横スクロール（または Shift＋ホイール）＝左右
 * - 表示枠が端まで来て動けないときは、ページ全体のスクロールに任せる
 * - ピンチ（Ctrl＋ホイール）はブラウザの拡大縮小に任せる
 */
export function attachScrollControls(wrap: HTMLElement, scene: OfficeScene): void {
  wrap.addEventListener(
    'wheel',
    (e) => {
      if (e.ctrlKey) return;
      const canvas = wrap.querySelector('canvas');
      if (!canvas || !canvas.clientWidth) return;
      // 画面の px → オフィスのドット
      const scale = canvas.clientWidth / scene.world.view.width;
      let dx = e.deltaX;
      let dy = e.deltaY;
      if (e.deltaMode === 1) {
        dx *= 16;
        dy *= 16;
      } else if (e.deltaMode === 2) {
        dx *= wrap.clientWidth;
        dy *= wrap.clientHeight;
      }
      if (e.shiftKey && dx === 0) [dx, dy] = [dy, 0];
      const moved = scene.scrollBy(dx / scale, dy / scale);
      if (moved.dx !== 0 || moved.dy !== 0) e.preventDefault();
    },
    { passive: false },
  );
}
