import type Phaser from 'phaser';

export type G = Phaser.GameObjects.Graphics;

const colorCache = new Map<string, number>();
/** '#rrggbb' → Phaser の色の数値 */
export const hex = (s: string): number => {
  const cached = colorCache.get(s);
  if (cached !== undefined) return cached;
  const v = parseInt(s.slice(1), 16);
  colorCache.set(s, v);
  return v;
};

/** ドット単位の四角を塗る */
export function fillRect(g: G, x: number, y: number, w: number, h: number, col: string, a = 1): void {
  g.fillStyle(hex(col), a);
  g.fillRect(Math.round(x), Math.round(y), w, h);
}

/** ドラッグ中の Claude を落とす先を光らせる */
export function glow(g: G, b: { x: number; y: number; width: number; height: number }, col = '#ffe14a'): void {
  fillRect(g, b.x, b.y, b.width, b.height, col, 0.14);
  g.lineStyle(2, hex(col), 1);
  g.strokeRect(b.x + 1, b.y + 1, b.width - 2, b.height - 2);
}
