import type { DecorKind, RoomDecor } from '@/domain/roomDecor';

/** 左上からの位置で四角を塗る */
type Rect = (x: number, y: number, w: number, h: number, col: string, a?: number) => void;

const DARK = '#2b3040';
const WOOD = '#8b5a2b';
const WOOD_DARK = '#6b4423';
const LEAF = '#3fa86b';
const LEAF_LIGHT = '#4fbf8f';
const POT = '#b3563a';
const SHADE = '#000000';

/** 飾りの家具の絵（大きさは domain/roomDecor.ts）。c は部屋ごとに決まる色、now は動くもの（水そうの魚・ランプ）に使う */
const DRAW: Record<DecorKind, (r: Rect, c: string, now: number) => void> = {
  sofa: (r, c) => {
    r(0, 0, 16, 28, c); r(0, 0, 4, 28, SHADE, 0.25); r(0, 0, 16, 4, SHADE, 0.15); r(0, 24, 16, 4, SHADE, 0.15);
    r(5, 5, 10, 8, '#ffffff', 0.15); r(5, 15, 10, 8, '#ffffff', 0.15);
  },
  vending: (r, c, now) => {
    r(0, 0, 16, 27, c); r(0, 0, 16, 2, '#ffffff', 0.3); r(2, 3, 9, 14, '#dff1ff');
    for (let i = 0; i < 9; i++) r(3 + (i % 3) * 3, 4 + Math.floor(i / 3) * 4, 2, 3, ['#d9534f', '#4fbf8f', '#f2b84b'][(i + (i >> 1)) % 3]);
    r(12, 5, 2, 2, Math.floor(now / 900) % 2 ? '#7dff9b' : '#3f9a5c'); r(12, 9, 2, 4, DARK); r(2, 20, 12, 4, DARK); r(0, 26, 16, 1, SHADE, 0.3);
  },
  server: (r, _c, now) => {
    r(0, 0, 16, 28, DARK); r(1, 1, 14, 26, '#3b4257');
    for (let i = 0; i < 5; i++) {
      r(2, 3 + i * 5, 12, 3, '#232838');
      r(3, 4 + i * 5, 1, 1, Math.floor(now / 300 + i * 1.7) % 3 ? '#3ddc84' : '#1f6b45'); r(5, 4 + i * 5, 1, 1, '#4aa3df'); r(9, 4 + i * 5, 4, 1, '#4b5470');
    }
  },
  aquarium: (r, c, now) => {
    r(1, 14, 18, 8, WOOD_DARK); r(1, 14, 18, 1, WOOD); r(0, 0, 20, 14, '#cfe6f5'); r(1, 2, 18, 11, '#4aa3df'); r(1, 11, 18, 2, '#d9c08a');
    r(3, 7, 1, 4, LEAF); r(15, 6, 1, 5, LEAF_LIGHT);
    const t = Math.floor(now / 260) % 24;
    const x = t < 12 ? 3 + t : 26 - t;
    r(x, 5, 3, 2, c); r(t < 12 ? x - 1 : x + 3, 5, 1, 2, '#ffffff', 0.7);
  },
  coffee: (r, c) => {
    r(0, 11, 18, 13, WOOD_DARK); r(0, 11, 18, 2, WOOD); r(3, 1, 9, 10, DARK); r(4, 2, 7, 3, c); r(6, 7, 3, 3, '#ffffff'); r(13, 8, 3, 3, '#f4f6fa'); r(3, 15, 12, 1, WOOD, 0.6);
  },
  lamp: (r, c) => {
    r(1, 0, 10, 2, '#f7e3a8'); r(0, 2, 12, 6, '#ffd873'); r(0, 7, 12, 1, c); r(5, 8, 2, 17, DARK); r(2, 25, 8, 3, DARK); r(-3, 8, 18, 9, '#ffe9a8', 0.12);
  },
  beanbag: (r, c) => {
    r(3, 0, 11, 3, c); r(1, 3, 16, 8, c); r(0, 6, 18, 7, c); r(4, 3, 9, 4, '#ffffff', 0.18); r(0, 12, 18, 2, SHADE, 0.25);
  },
  printer: (r) => {
    r(0, 9, 18, 9, '#6e7788'); r(2, 12, 14, 1, '#4a5568'); r(1, 2, 16, 8, '#d7dce6'); r(4, 0, 10, 3, '#ffffff'); r(3, 6, 12, 1, DARK); r(13, 3, 2, 2, '#3ddc84');
  },
  boxes: (r, c) => {
    r(0, 9, 18, 11, '#b98a55'); r(8, 9, 2, 11, '#d9b37c'); r(2, 0, 12, 9, '#c79a63'); r(7, 0, 2, 9, c); r(0, 19, 18, 1, SHADE, 0.25);
  },
  tallPlant: (r, c) => {
    r(4, 18, 8, 8, c); r(3, 17, 10, 2, c); r(7, 8, 2, 10, '#2f7d4f'); r(1, 6, 6, 4, LEAF); r(9, 4, 6, 4, LEAF); r(5, 0, 6, 6, LEAF_LIGHT); r(2, 11, 5, 3, LEAF_LIGHT); r(9, 10, 5, 3, LEAF);
  },
  arcade: (r, c, now) => {
    r(0, 0, 16, 27, c); r(1, 1, 14, 3, '#ffe14a'); r(2, 5, 12, 8, '#10142a');
    r(3 + (Math.floor(now / 200) % 9), 10, 2, 1, '#3ddc84'); r(4, 6, 2, 2, '#ff5d7d'); r(9, 7, 2, 1, '#9fd6ff');
    r(0, 14, 16, 4, DARK); r(3, 14, 1, 2, '#ff5d7d'); r(9, 15, 2, 1, '#ffe14a'); r(12, 15, 2, 1, '#4aa3df'); r(0, 26, 16, 1, SHADE, 0.3);
  },
  catTower: (r, c) => {
    r(1, 25, 16, 3, WOOD); r(7, 3, 3, 22, '#d9c7a3'); r(0, 13, 11, 3, c); r(7, 1, 11, 3, c);
    // いちばん上で丸くなっている猫
    r(10, -3, 7, 4, '#f0a35e'); r(9, -4, 3, 3, '#f0a35e'); r(9, -5, 1, 1, '#f0a35e'); r(11, -5, 1, 1, '#f0a35e');
  },
  bench: (r, c) => {
    r(0, 0, 44, 5, c); r(0, 0, 44, 1, '#ffffff', 0.3); r(0, 6, 44, 4, WOOD); r(2, 10, 3, 6, WOOD_DARK); r(39, 10, 3, 6, WOOD_DARK);
  },
  lowShelf: (r, c) => {
    r(0, 3, 42, 14, WOOD_DARK); r(0, 3, 42, 2, WOOD); r(2, 7, 18, 8, '#3a2410'); r(22, 7, 18, 8, '#3a2410');
    for (let i = 0; i < 6; i++) r(3 + i * 3, 9 + (i % 2), 2, 6 - (i % 2), ['#d9534f', '#4aa3df', '#f2b84b', '#4fbf8f', '#b06fd8', '#e8ecf5'][i]);
    r(24, 10, 6, 5, c); r(32, 11, 6, 4, '#cfd6e6'); r(5, 0, 5, 3, POT); r(33, 0, 4, 3, '#f4f6fa');
  },
  planters: (r) => {
    r(0, 8, 42, 7, '#7a5a3c'); r(0, 8, 42, 1, '#9a7650');
    for (let i = 0; i < 6; i++) {
      r(1 + i * 7, 3 + (i % 2) * 2, 5, 6 - (i % 2) * 2, i % 2 ? LEAF : LEAF_LIGHT);
      if (i % 2) r(3 + i * 7, 3, 2, 2, ['#ff8fa8', '#ffe14a', '#ffffff'][i >> 1]);
    }
  },
  couch: (r, c) => {
    r(0, 0, 40, 16, c); r(0, 0, 40, 6, SHADE, 0.18); r(0, 2, 5, 14, SHADE, 0.25); r(35, 2, 5, 14, SHADE, 0.25); r(6, 7, 13, 6, '#ffffff', 0.15); r(21, 7, 13, 6, '#ffffff', 0.15); r(0, 15, 40, 1, SHADE, 0.3);
  },
  crates: (r, c) => {
    r(0, 4, 17, 12, '#b98a55'); r(7, 4, 3, 12, '#d9b37c'); r(19, 2, 17, 14, c); r(19, 2, 17, 2, '#ffffff', 0.25); r(22, 8, 11, 3, '#ffffff', 0.5); r(0, 15, 36, 1, SHADE, 0.25);
  },
};

/** 床に敷くラグ（上を歩ける） */
function drawRug(r: Rect, { style, color, x, y, width: w, height: h }: RoomDecor['rug']): void {
  if (style === 'none') return;
  if (style === 'round') {
    r(x + 8, y, w - 16, h, color, 0.55); r(x + 4, y + 4, 4, h - 8, color, 0.55); r(x + w - 8, y + 4, 4, h - 8, color, 0.55);
    r(x, y + 10, 4, h - 20, color, 0.55); r(x + w - 4, y + 10, 4, h - 20, color, 0.55);
    r(x + 14, y + 8, w - 28, h - 16, '#ffffff', 0.14);
    return;
  }
  r(x, y, w, h, color, 0.5);
  if (style === 'stripe') for (let dy = 6; dy < h - 4; dy += 8) r(x, y + dy, w, 3, '#ffffff', 0.16);
  else for (let row = 0; row < h / 8; row++) for (let col = row % 2; col < w / 8; col += 2) r(x + col * 8, y + row * 8, 8, 8, '#ffffff', 0.12);
  r(x, y, w, 2, '#ffffff', 0.25); r(x, y + h - 2, w, 2, '#ffffff', 0.25);
}

export function drawDecor(r: Rect, decor: RoomDecor, now: number): void {
  drawRug(r, decor.rug);
  for (const d of decor.items) DRAW[d.kind]((x, y, w, h, col, a) => r(d.x + x, d.y + y, w, h, col, a), d.color, now);
}
