import type Phaser from 'phaser';

export type G = Phaser.GameObjects.Graphics;

const colorCache = new Map<string, number>();
/** '#rrggbb' → Phaser の色の数値 */
export const hex = (s: string): number => {
  let v = colorCache.get(s);
  if (v === undefined) colorCache.set(s, (v = parseInt(s.slice(1), 16)));
  return v;
};

/** ドット単位の四角を塗る */
export function fillRect(g: G, x: number, y: number, w: number, h: number, col: string, a = 1): void {
  g.fillStyle(hex(col), a);
  g.fillRect(Math.round(x), Math.round(y), w, h);
}
