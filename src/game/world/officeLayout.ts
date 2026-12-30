import { planRooms } from '@/domain/floorPlan';
import { hallLines, LINE, type Hall } from '@/domain/hallWalk';
import type { ActKind, Department, FurnitureKey } from '@/domain/types';

/** 外壁 / 部屋1カラムの幅・部屋の高さ / 廊下の幅 */
export const M = 8;
const CW = 124;
export const RH = 144;
export const GAP = 20;
/** 部屋の段の下を横に通る通路の高さ。未配属の人数が多くて列を分けると、LINE ずつ高くなる */
const HALL_H = 30;
/** 未配属の Claude の zoneId（部署の ID とは重ならない） */
export const LOBBY_ID = '__lobby__';

export type Rect = [number, number, number, number];

/** 家具の範囲（部屋内座標）。1カラムの部屋では、3つを詰めて並べる */
export const furnitureRect = (width: number): Record<FurnitureKey, Rect> => {
  const narrow = width <= CW;
  return {
    shelf: [narrow ? 4 : 8, 12, 40, 22],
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
}

export interface WorldLayout {
  /** オフィス全体の大きさ */
  width: number;
  height: number;
  /** カラムの数 */
  cols: number;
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
export const roomWalk = (z: ZoneLayout): Box => ({ x: z.ox + 33, y: z.oy + 56, width: z.width - 66, height: RH - 56 - 28 });

/** 部署（並び順）を人数に合わせた幅で並べ、未配属の人数と合わせて、オフィス全体の大きさと、各部屋・通路の位置を計算する */
export function computeWorld(depts: Department[], columns: number, people: number[], waiting = 0): WorldLayout {
  const { cols, rooms } = planRooms(depts.map((_, i) => people[i] ?? 0), columns);
  const rows = Math.max(1, (rooms.at(-1)?.row ?? 0) + 1);
  const widthOf = (span: number) => span * CW + (span - 1) * GAP;
  const inner = widthOf(cols);
  const walk = inner - 20;
  const hallH = HALL_H + (hallLines(walk, Math.ceil(waiting / rows)) - 1) * LINE;
  const topOf = (row: number) => M + row * (RH + hallH);
  /** row 段目の部屋のすきま。頭が奥の壁より上に出ない高さから歩ける */
  const gapsOf = (row: number) =>
    rooms.filter((r) => r.row === row && r.col > 0).map((r) => ({ x: M + r.col * (CW + GAP) - GAP / 2, from: topOf(row) + 24, to: topOf(row) + RH }));
  return {
    width: M * 2 + inner,
    height: topOf(rows) + M,
    cols,
    halls: Array.from({ length: rows }, (_, row) => ({
      x: M + 10,
      y: topOf(row) + RH + 18,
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
      };
    }),
  };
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
