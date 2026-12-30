import { columnsFor, planRooms } from '@/domain/floorPlan';
import { hallLines, LINE, type Hall } from '@/domain/hallWalk';
import type { ActKind, Department, FurnitureKey } from '@/domain/types';

/** 外壁 / 部屋1カラムの幅・部屋の高さの下限 / 廊下の幅 */
export const M = 8;
const CW = 124;
const RH = 144;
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

export type Rect = [number, number, number, number];

/** 家具の範囲（部屋内座標）。1カラムの部屋では、3つを詰めて並べる。本棚は、左上の部署名の看板と重ならないよう、床に立てて低く置く */
export const furnitureRect = (width: number): Record<FurnitureKey, Rect> => {
  const narrow = width <= CW;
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
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** 部署の部屋の中で Claude の足元が動ける範囲。奥の家具と、左右・手前の壁ぎわの家具にかからないようにする */
export const roomWalk = (z: ZoneLayout): Box => ({ x: z.ox + 33, y: z.oy + 56, width: z.width - 66, height: z.height - 56 - 28 });

const widthOf = (span: number) => span * CW + (span - 1) * GAP;

/** 部屋を columns 以下のカラムに並べたときの、伸ばす前の大きさ */
function measure(counts: number[], columns: number, waiting: number, exact = false) {
  const { cols, rooms } = planRooms(counts, columns, exact);
  const rows = Math.max(1, (rooms.at(-1)?.row ?? 0) + 1);
  const inner = widthOf(cols);
  const walk = inner - 20;
  const baseHallH = HALL_H + (hallLines(walk, Math.ceil(waiting / rows)) - 1) * LINE;
  return { cols, rooms, rows, walk, baseHallH, width: M * 2 + inner, baseHeight: M * 2 + rows * (RH + baseHallH) };
}

/**
 * 部署（並び順）を人数に合わせた幅で並べ、未配属の人数と合わせて、オフィス全体の大きさと、各部屋・通路の位置を計算する。
 * 縦横比（高さ÷幅）が minRatio に足りないときは、はみ出さない範囲でカラムを減らして段を増やし、残りは部屋と通路を縦に伸ばして届かせる
 */
export function computeWorld(depts: Department[], columns: number, people: number[], waiting = 0, minRatio = 0): WorldLayout {
  const counts = depts.map((_, i) => people[i] ?? 0);
  let plan = measure(counts, columns, waiting);
  // いちばん人数の多い部屋が入る数よりは減らさない
  for (let c = plan.cols - 1; c >= Math.max(2, ...counts.map(columnsFor)); c--) {
    const next = measure(counts, c, waiting, true);
    const spare = 1 - counts.reduce((sum, n) => sum + columnsFor(n), 0) / (next.rows * next.cols);
    if (next.baseHeight <= next.width * minRatio && spare <= MAX_SPARE) plan = next;
  }
  const { cols, rooms, rows, walk, baseHallH, width, baseHeight } = plan;
  const height = Math.max(baseHeight, Math.floor(width * minRatio));
  const extra = Math.floor((height - baseHeight) / rows); // 段で割り切れない分は、いちばん下の通路の床になる
  const roomHeight = RH + Math.round(extra * ROOM_SHARE);
  const hallH = baseHallH + RH + extra - roomHeight;
  const topOf = (row: number) => M + row * (roomHeight + hallH);
  /** row 段目の部屋のすきま。頭が奥の壁より上に出ない高さから歩ける */
  const gapsOf = (row: number) =>
    rooms.filter((r) => r.row === row && r.col > 0).map((r) => ({ x: M + r.col * (CW + GAP) - GAP / 2, from: topOf(row) + GAP_TOP, to: topOf(row) + roomHeight }));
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
        ox: M + col * (CW + GAP), oy: topOf(row),
        width: widthOf(span),
        height: roomHeight,
      };
    }),
  };
}

/** 高さだけが変わったときに、通路やすきまにいる人の y を、新しいオフィスの同じところへ移す */
export function stretchY(from: WorldLayout, to: WorldLayout, y: number): number {
  const row = Math.max(0, from.halls.findIndex((h) => y <= h.y + h.height));
  const a = from.halls[row];
  const b = to.halls[row];
  if (y >= a.y) return b.y + Math.min(1, (y - a.y) / a.height) * b.height;
  // 通路の上端より上は、すきま。通路の上端からの遠さの割合を保つ
  const depth = (w: WorldLayout) => w.roomHeight + HALL_TOP - GAP_TOP;
  return b.y - ((a.y - y) / depth(from)) * depth(to);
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
