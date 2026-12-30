/** 未配属の Claude が歩く、部屋の外の通路。座標はすべて足元（胴体の下端）のもの */
export interface Point {
  x: number;
  y: number;
}
export interface Area extends Point {
  width: number;
  height: number;
}
/** 隣り合う部屋のすきま。x はその中央、from〜to は歩ける縦の範囲 */
export interface Gap {
  x: number;
  from: number;
  to: number;
}
/** 部屋の段の下を横に通る通路と、そこから入れるすきま（上下の段） */
export interface Hall extends Area {
  gaps: Gap[];
}

/** 1人が歩くのに最低限ほしい幅（名札が隣と重ならないように）と、列を分けるときの間隔 */
const CELL = 58;
export const LINE = 26;
/** すきまへ寄り道する割合 */
const DETOUR = 0.2;

/** 幅 width の通路に count 人を並べるのに要る列の数 */
export const hallLines = (width: number, count: number): number => Math.max(1, Math.ceil(count / Math.max(1, Math.floor(width / CELL))));

/** 通路にいる count 人それぞれの持ち場。名札が重ならないように、横に分け、多ければ列も分ける */
export function hallCells(hall: Area, count: number): Area[] {
  const lines = hallLines(hall.width, count);
  // 通路が高ければ、その分だけ列の間隔と、列ごとに歩ける高さを広げる
  const spare = Math.max(0, hall.height - 8 - (lines - 1) * LINE) / lines;
  const step = LINE + spare;
  return Array.from({ length: count }, (_, i) => {
    const line = i % lines;
    const width = hall.width / Math.ceil((count - line) / lines);
    const margin = count > lines ? Math.min(width / 2 - 4, 20) : 0; // 名札の幅の分だけ、隣との境から離れる
    return {
      x: hall.x + Math.floor(i / lines) * width + margin,
      y: hall.y + Math.min(line * step, hall.height),
      width: width - margin * 2,
      height: Math.max(0, Math.min(6 + spare, hall.height - line * step)),
    };
  });
}

/** 範囲の中で、p にいちばん近いところ */
export const nearestIn = (a: Area, p: Point): Point => ({
  x: Math.min(Math.max(p.x, a.x), a.x + a.width),
  y: Math.min(Math.max(p.y, a.y), a.y + a.height),
});

/** p にいちばん近い、通路かすきまの中のところと、その段 */
export function nearestHall(halls: Hall[], p: Point): Point & { row: number } {
  const spots = halls.flatMap((h, row) => [
    { row, ...nearestIn(h, p) },
    ...h.gaps.map((g) => ({ row, x: g.x, y: Math.min(Math.max(p.y, g.from), g.to) })),
  ]);
  const far = (s: Point) => Math.hypot(s.x - p.x, s.y - p.y);
  return spots.reduce((a, b) => (far(b) < far(a) ? b : a));
}

/**
 * 次に歩く道順。ふだんは持ち場（cell）の中、ときどき近くのすきまへ寄り道する。
 * すきまの出入りは、必ずその入口を通るので、部屋の中は横切らない
 */
export function hallRoute(from: Point, cell: Area, hall: Hall, random: () => number = Math.random): Point[] {
  const bottom = hall.y + hall.height;
  const route: Point[] = [];
  // いますきまにいるなら、まず通路に出る
  if (from.y < hall.y) route.push({ x: from.x, y: hall.y });
  else if (from.y > bottom) route.push({ x: from.x, y: bottom });

  const near = [...hall.gaps].sort((a, b) => Math.abs(a.x - from.x) - Math.abs(b.x - from.x)).slice(0, 2);
  if (!route.length && near.length && random() < DETOUR) {
    const gap = near[Math.floor(random() * near.length)];
    route.push({ x: gap.x, y: gap.to <= hall.y ? hall.y : bottom });
    route.push({ x: gap.x, y: gap.from + random() * (gap.to - gap.from) });
  } else route.push({ x: cell.x + random() * cell.width, y: cell.y + random() * cell.height });
  return route;
}
