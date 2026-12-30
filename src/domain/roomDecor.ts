/** 部屋の飾り（置いてあるだけの家具）の種類と大きさ（ドット）。絵は game/world/furniture.ts */
export const SIDE_DECOR = {
  sofa: [16, 28], vending: [16, 27], server: [16, 28], aquarium: [20, 22], coffee: [18, 24], lamp: [12, 28],
  beanbag: [18, 14], printer: [18, 18], boxes: [18, 20], tallPlant: [16, 26], arcade: [16, 27], catTower: [18, 28],
} as const satisfies Record<string, readonly [number, number]>;
export const FRONT_DECOR = {
  bench: [44, 16], lowShelf: [42, 17], planters: [42, 15], couch: [40, 16], crates: [36, 16],
} as const satisfies Record<string, readonly [number, number]>;
export const RUGS = ['stripe', 'round', 'check', 'none'] as const;

export type DecorKind = keyof typeof SIDE_DECOR | keyof typeof FRONT_DECOR;
export interface Decor {
  kind: DecorKind;
  /** 部屋の左上からの位置（ドット） */
  x: number;
  y: number;
  color: string;
}
export interface RoomDecor {
  rug: { style: (typeof RUGS)[number]; color: string };
  items: Decor[];
}

const COLORS = ['#c9675b', '#5b8fc9', '#5fae7a', '#d6a24a', '#9a78c8', '#4fa7a7'];
/** 左右の壁ぎわ（x は左端・右端、y は下端）と、手前の壁ぎわ（中央の入口は空ける）の置き場所 */
const SIDE_X = { left: 6, right: 178 };
const SIDE_BOTTOMS = [94, 128, 162];
const FRONT = [{ x: 21, width: 56 }, { x: 107, width: 56 }];
const FRONT_BOTTOM = 183;

/** 文字列から決まる乱数（0〜1）。同じ文字列なら、いつも同じ並び */
function randomOf(seed: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 部署の部屋の飾り。ID は作成時にランダムに付くので、部署ごとに違う部屋になり、開き直しても変わらない */
export function roomDecor(departmentId: string): RoomDecor {
  const random = randomOf(departmentId);
  const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)];
  const shuffle = <T>(list: T[]): T[] => {
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
    return list;
  };
  const sides = shuffle(Object.keys(SIDE_DECOR) as (keyof typeof SIDE_DECOR)[]);
  const fronts = shuffle(Object.keys(FRONT_DECOR) as (keyof typeof FRONT_DECOR)[]);

  const spots = shuffle((['left', 'right'] as const).flatMap((side) => SIDE_BOTTOMS.map((bottom) => ({ side, bottom }))));
  const items: Decor[] = spots.slice(0, 4 + Math.floor(random() * 3)).map(({ side, bottom }, i) => {
    const kind = sides[i];
    const [w, h] = SIDE_DECOR[kind];
    return { kind, x: side === 'left' ? SIDE_X.left : SIDE_X.right - w, y: bottom - h, color: pick(COLORS) };
  });
  for (const [i, { x, width }] of FRONT.entries()) {
    if (random() < 0.2) continue;
    const kind = fronts[i];
    const [w, h] = FRONT_DECOR[kind];
    items.push({ kind, x: x + Math.floor((width - w) / 2), y: FRONT_BOTTOM - h, color: pick(COLORS) });
  }
  return { rug: { style: pick(RUGS), color: pick(COLORS) }, items };
}
