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
  rug: { style: (typeof RUGS)[number]; color: string; x: number; y: number; width: number; height: number };
  items: Decor[];
}

const COLORS = ['#c9675b', '#5b8fc9', '#5fae7a', '#d6a24a', '#9a78c8', '#4fa7a7'];
/** 壁ぎわの家具と壁のあいだ */
const WALL = 6;
/** 横の壁ぎわに置く数。高い部屋では間をあけて並べる（窓の大きさを変えるたびに家具が入れ替わらないよう、数は変えない） */
const SIDE_COUNT = 2;
/** 横の壁ぎわの1つ分の高さの下限と、いちばん下の家具の下端（部屋の下端から。その下は観葉植物） */
const SIDE_STEP = 32;
const SIDE_FROM = 26;
/** 奥の家具にかからない、横の壁ぎわの上端 */
const SIDE_TOP = 44;
/** 手前の壁ぎわの1つ分の幅。中央の入口と、両端の観葉植物のあいだに入るだけ置く */
const FRONT_WIDTH = 56;
const FRONT_LEFT = 21;
const DOOR = 15;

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

/** 部署の部屋（幅・高さはドット）の飾り。ID は作成時にランダムに付くので、部署ごとに違う部屋になり、開き直しても変わらない */
export function roomDecor(departmentId: string, width: number, height: number): RoomDecor {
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

  const rug = { style: pick(RUGS), color: pick(COLORS) };
  const step = Math.max(SIDE_STEP, Math.floor((height - SIDE_FROM - SIDE_TOP) / SIDE_COUNT));
  const bottoms = Array.from({ length: SIDE_COUNT }, (_, i) => height - SIDE_FROM - i * step);
  const spots = shuffle((['left', 'right'] as const).flatMap((side) => bottoms.map((bottom) => ({ side, bottom }))));
  const items: Decor[] = spots.slice(0, spots.length - Math.floor(random() * 2)).map(({ side, bottom }, i) => {
    const kind = sides[i];
    const [w, h] = SIDE_DECOR[kind];
    return { kind, x: side === 'left' ? WALL : width - WALL - w, y: bottom - h, color: pick(COLORS) };
  });
  // 入口の左右に、同じ数ずつ
  const half = width / 2 - DOOR - FRONT_LEFT;
  const each = Math.floor(half / FRONT_WIDTH);
  for (let i = 0; i < each * 2; i++) {
    if (random() < 0.2) continue;
    const kind = fronts[i % fronts.length];
    const [w, h] = FRONT_DECOR[kind];
    const slot = half / each;
    const left = i % 2 === 0 ? FRONT_LEFT : width / 2 + DOOR;
    items.push({ kind, x: Math.round(left + (i >> 1) * slot + (slot - w) / 2), y: height - 5 - h, color: pick(COLORS) });
  }
  // ラグは中央。模様（8ドットのます）が割り切れる大きさにする
  const rugWidth = Math.max(56, Math.floor((width - 96) / 8) * 8);
  return { rug: { ...rug, x: (width - rugWidth) / 2, y: 62, width: rugWidth, height: Math.floor((height - 96) / 8) * 8 }, items };
}
