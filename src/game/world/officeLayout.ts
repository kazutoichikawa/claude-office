import { columnsFor, planRooms } from '@/domain/floorPlan';
import { hallLines, LINE, type Hall, type Point } from '@/domain/hallWalk';
import type { Lane, Station } from '@/game/world/factoryLayout';
import type { ActKind, Department, FurnitureKey } from '@/domain/types';

/** 外壁 / 部屋1カラムの幅・部屋の高さの下限 / 廊下の幅 */
export const M = 8;
const CW = 124;
const RH = 128;
export const GAP = 20;
/** 部屋の段の下を横に通る通路の高さ。未配属の人数が多くて列を分けると、LINE ずつ高くなる */
const HALL_H = 30;
/** 画面の下に余白が出るときに足す高さのうち、部屋に回す割合（残りは通路） */
const ROOM_SHARE = 0.65;
/** 段を増やすときに許す、余るカラムの割合。多いと、少ない人数の部屋が段いっぱいに広がってしまう */
const MAX_SPARE = 0.3;
/** 通路のうち、上の部屋の下端から足元が動ける範囲まで（頭と名札の分）と、すきまの上端 */
const HALL_TOP = 18;
const GAP_TOP = 24;
/** 未配属の Claude の zoneId（部署の ID とは重ならない） */
export const LOBBY_ID = '__lobby__';
/** オフィスの出口（ここに Claude を落とすと、確認のうえ削除する） */
export const EXIT_ID = '__exit__';

export type Rect = [number, number, number, number];

/** 家具の範囲（部屋内座標）。1カラムの部屋では、3つを詰めて並べる。本棚は、左上の部署名の看板と重ならないよう、床に立てて低く置く */
export const furnitureRect = (width: number): Record<FurnitureKey, Rect> => {
  const narrow = width < CW + 12;
  return {
    shelf: [narrow ? 4 : 8, 20, 40, 22],
    board: [narrow ? 45 : width - 80, 11, 46, 23],
    cab: [width - 30, 12, 24, 28],
  };
};

/** 行動 → 使う家具（それ以外の行動は歩きながら） */
export const ACT_FURNITURE: Partial<Record<ActKind, FurnitureKey>> = { read: 'shelf', file: 'cab', check: 'board' };

export interface ZoneLayout {
  dept: Department;
  index: number;
  /** A1, B1 ... */
  code: string;
  /** ワールド座標での部屋の左上 */
  ox: number;
  oy: number;
  /** 部屋の幅（ドット）と、使っているカラムの数（人数で決まる） */
  width: number;
  span: number;
  /** 部屋の高さ（どの部屋も同じ） */
  height: number;
}

export interface WorldLayout {
  /** オフィス全体の大きさ */
  width: number;
  height: number;
  /** カラムの数 */
  cols: number;
  /** 部屋の高さ */
  roomHeight: number;
  zones: ZoneLayout[];
  /** 未配属の Claude が歩く、部屋の外の通路（段ごと） */
  halls: Hall[];
  /** タスクの工場なら、その持ち場（部屋と通路は無い） */
  stations?: Station[];
  /** 工場の横の、エピックが指揮する監督室（エピックがいるときだけ） */
  lounge?: Box;
  /** 工場を分ける、エピックごとの班の帯 */
  lanes?: Lane[];
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** その位置が範囲の中か */
export const within = (b: Box, x: number, y: number): boolean => x >= b.x && x < b.x + b.width && y >= b.y && y < b.y + b.height;

/** オフィスの出口の付近。いちばん下の通路の右端と、その外壁（通路はこれより低くならないので、部屋にはかからない） */
export const officeExit = (w: Pick<WorldLayout, 'width' | 'height'>): Box => ({ x: w.width - M - 34, y: w.height - M - HALL_H, width: 34 + M, height: HALL_H });

/** 部署の部屋の中で Claude の足元が動ける範囲。奥の家具と、左右・手前の壁ぎわの家具にかからないようにする */
export const roomWalk = (z: ZoneLayout): Box => ({ x: z.ox + 33, y: z.oy + 56, width: z.width - 66, height: z.height - 56 - 28 });

/** 部屋の入口（手前の壁の中央） */
export const doorOf = (z: ZoneLayout): Point => ({ x: z.ox + z.width / 2, y: z.oy + z.height });

/** 通路の床の帯（部屋の手前の壁から、次の段の部屋の奥の壁まで） */
export const hallFloor = (h: Hall): Box => ({ x: h.x - 10, y: h.y - HALL_TOP, width: h.width + 20, height: h.height + 22 });

const widthOf = (span: number, column = CW) => span * column + (span - 1) * GAP;

/** 部屋を columns 以下のカラムに並べたときの、伸ばす前の大きさ */
function measure(counts: number[], columns: number, waiting: number, exact = false) {
  const { cols, rooms } = planRooms(counts, columns, exact);
  const rows = Math.max(1, (rooms.at(-1)?.row ?? 0) + 1);
  const inner = widthOf(cols);
  const baseHallH = HALL_H + (hallLines(inner - 20, Math.ceil(waiting / rows)) - 1) * LINE;
  return { cols, rooms, rows, baseHallH, width: M * 2 + inner, baseHeight: M * 2 + rows * (RH + baseHallH) };
}

type Plan = ReturnType<typeof measure>;

/** 高さの下限を満たす並べ方：はみ出さない範囲でカラムを減らして、段を増やす */
function fillPlan(plans: Plan[], first: Plan, ratio: number): Plan {
  return plans.filter((p) => p.cols < first.cols && p.baseHeight <= p.width * ratio).reduce((a, b) => (b.cols < a.cols ? b : a), first);
}

/** 決められた高さに収める並べ方：すべての部屋がいちばん大きく映るもの */
function fitPlan(plans: Plan[], ratio: number): Plan {
  const scale = (p: Plan) => Math.min(1 / p.width, ratio / p.baseHeight);
  return plans.reduce((a, b) => (scale(b) > scale(a) ? b : a));
}

/**
 * 部署（並び順）を人数に合わせた幅で並べ、未配属の人数と合わせて、オフィス全体の大きさと、各部屋・通路の位置を計算する。
 * ratio は枠の縦横比（高さ÷幅）。足りなければ部屋と通路を縦に伸ばして届かせる。
 * fixed なら、中身より低い枠にもちょうど収める（カラムを横に伸ばすので、どの部屋も隠れない）
 */
export function computeWorld(depts: Department[], columns: number, people: number[], waiting = 0, ratio = 0, fixed = false): WorldLayout {
  const counts = depts.map((_, i) => people[i] ?? 0);
  const need = counts.map(columnsFor);
  const total = need.reduce((a, b) => a + b, 0);
  const least = Math.max(2, ...need); // いちばん人数の多い部屋が入る数よりは減らさない
  // カラムの数ごとの並べ方。右が余りすぎるものは除く（段が1つなら余らないので、1つは残る）
  const plans = Array.from({ length: Math.max(1, total - least + 1) }, (_, i) => measure(counts, least + i, waiting, true)).filter(
    (p) => p.cols >= total || 1 - total / (p.rows * p.cols) <= MAX_SPARE,
  );
  const plan = fixed && ratio > 0 ? fitPlan(plans, ratio) : fillPlan(plans, measure(counts, columns, waiting), ratio);
  const { cols, rooms, rows, baseHallH, baseHeight } = plan;
  // 横に伸ばす分は、どのカラムにも同じだけ足す（部屋の中央がドットの境目に来るよう偶数で）
  const column = CW + (fixed && ratio > 0 ? 2 * Math.ceil(Math.max(0, baseHeight / ratio - plan.width) / cols / 2) : 0);
  const width = M * 2 + widthOf(cols, column);
  const walk = width - M * 2 - 20;
  const height = Math.max(baseHeight, Math.floor(width * ratio));
  const extra = Math.floor((height - baseHeight) / rows); // 段で割り切れない分は、いちばん下の通路の床になる
  const roomHeight = RH + Math.round(extra * ROOM_SHARE);
  const hallH = baseHallH + RH + extra - roomHeight;
  const topOf = (row: number) => M + row * (roomHeight + hallH);
  /** row 段目の部屋のすきま。頭が奥の壁より上に出ない高さから歩ける */
  const gapsOf = (row: number) =>
    rooms.filter((r) => r.row === row && r.col > 0).map((r) => ({ x: M + r.col * (column + GAP) - GAP / 2, from: topOf(row) + GAP_TOP, to: topOf(row) + roomHeight }));
  return {
    width,
    height,
    cols,
    roomHeight,
    halls: Array.from({ length: rows }, (_, row) => ({
      x: M + 10,
      y: topOf(row) + roomHeight + HALL_TOP,
      width: walk,
      height: hallH - 22,
      gaps: [...gapsOf(row), ...gapsOf(row + 1)],
    })),
    zones: depts.map((dept, index) => {
      const { col, row, span } = rooms[index];
      return {
        dept, index, span,
        code: String.fromCharCode(65 + col) + (row + 1),
        ox: M + col * (column + GAP), oy: topOf(row),
        width: widthOf(span, column),
        height: roomHeight,
      };
    }),
  };
}

/** 段の数と、すきまの並びが同じか（同じなら、大きさが変わっても movedPoint で同じところへ移せる） */
export const sameShape = (a: WorldLayout, b: WorldLayout): boolean => {
  const shape = (w: WorldLayout) => JSON.stringify(w.halls.map((h) => h.gaps.map((g) => g.to <= h.y)));
  return shape(a) === shape(b);
};

/** オフィスの大きさだけが変わったときに、通路やすきまにいる人を、新しいオフィスの同じところへ移す */
export function movedPoint(from: WorldLayout, to: WorldLayout, { x, y }: Point): Point {
  const row = Math.max(0, from.halls.findIndex((h) => y <= h.y + h.height));
  const a = from.halls[row];
  const b = to.halls[row];
  if (y >= a.y) return { x: b.x + ((x - a.x) / a.width) * b.width, y: b.y + Math.min(1, (y - a.y) / a.height) * b.height };
  // 通路の上端より上は、すきま。いちばん近いすきまの中央で、通路の上端からの遠さの割合を保つ
  const depth = (w: WorldLayout) => w.roomHeight + HALL_TOP - GAP_TOP;
  const gap = a.gaps.reduce((best, g, i) => (g.to <= a.y && (best < 0 || Math.abs(g.x - x) < Math.abs(a.gaps[best].x - x)) ? i : best), -1);
  return { x: gap < 0 ? x : b.gaps[gap].x, y: b.y - ((a.y - y) / depth(from)) * depth(to) };
}

/**
 * いまいるところ（部屋の中・通路・すきま）から、右下の出口までの道順。部屋からは入口を通って通路に出て、すきまを通って下の段へ降りる。
 * 段いっぱいに広がった部屋の前ではすきまが無いので、その部屋の中を通り抜ける
 */
export function exitRoute(w: WorldLayout, from: Point): Point[] {
  const route: Point[] = [];
  const room = w.zones.find((z) => within({ x: z.ox, y: z.oy, width: z.width, height: z.height }, from.x, from.y));
  const found = w.halls.findIndex((h) => from.y <= h.y + h.height);
  let row = found < 0 ? w.halls.length - 1 : found;
  let x = from.x;
  if (room) {
    const walk = roomWalk(room);
    x = doorOf(room).x;
    route.push({ x, y: Math.max(from.y, walk.y + walk.height) });
  }
  if (from.y < w.halls[row].y) route.push({ x, y: w.halls[row].y });
  for (; row < w.halls.length - 1; row++) {
    const hall = w.halls[row];
    const next = w.halls[row + 1];
    const below = next.gaps.filter((g) => g.to <= next.y).map((g) => g.x);
    const doors = w.zones.filter((z) => z.oy > hall.y && z.oy < next.y).map((z) => doorOf(z).x);
    const ways = below.length ? below : doors;
    x = ways.reduce((a, b) => (Math.abs(b - x) < Math.abs(a - x) ? b : a), ways[0] ?? x);
    route.push({ x, y: hall.y + hall.height }, { x, y: next.y });
  }
  const exit = officeExit(w);
  const y = exit.y + exit.height - 6;
  route.push({ x: exit.x + 8, y }, { x: w.width - M / 2, y });
  return route;
}

/** Claude 1体ぶんの演出状態（本が飛び出る・ボードに印が付く など） */
export interface AgentFx {
  act: ActKind | 'idle';
  highlight: FurnitureKey | null;
  boardTicks: number;
  boardT0: number;
  boardDur: number;
}

export const createAgentFx = (): AgentFx => ({
  act: 'idle', highlight: null, boardTicks: 0, boardT0: 0, boardDur: 1,
});
