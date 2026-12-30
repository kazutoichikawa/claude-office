import type { ActKind, Department, FurnitureKey } from '../../domain/types';

/** 外壁 / 部屋の幅・高さ / 廊下の幅 */
export const M = 8;
export const RW = 184;
export const RH = 188;
export const GAP = 16;
/** 部屋の並びの上にある広場（未紐づけの Claude が歩く）の高さ */
export const LOBBY_H = 64;
/** 広場にいる Claude の zoneId（部署の ID とは重ならない） */
export const LOBBY_ID = '__lobby__';

export type Rect = [number, number, number, number];

/** 家具の範囲（部屋内座標） */
export const FURNITURE_RECT: Record<FurnitureKey, Rect> = {
  shelf: [8, 12, 40, 22],
  board: [104, 11, 46, 23],
  cab: [154, 12, 24, 28],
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
}

export interface WorldLayout {
  /** オフィス全体の大きさ */
  width: number;
  height: number;
  /** 画面に出す表示枠の大きさ（最大で横・縦 VIEW_ZONES 部署分）。全体がこれより大きければスクロールで動かす */
  view: { width: number; height: number };
  zones: ZoneLayout[];
  /** 未紐づけの Claude が歩く広場 */
  lobby: Box;
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** 部署の部屋の中で Claude の足元が動ける範囲。奥の家具と、手前の壁・観葉植物にかからないようにする */
export const roomWalk = (z: ZoneLayout): Box => ({ x: z.ox + 14, y: z.oy + 56, width: RW - 28, height: RH - 56 - 28 });

/** 広場の中で Claude の足元（胴体の下端）が動ける範囲。上は名札と吹き出しが切れないように空ける */
export const lobbyWalk = (l: Box): Box => ({ x: l.x + 10, y: l.y + 36, width: l.width - 20, height: l.height - 44 });

/** 表示枠に一度に入れる部署の数（横・縦） */
export const VIEW_ZONES = { cols: 2, rows: 2 };

/** 部署の col/row からオフィス全体の大きさと各部屋の位置を計算する */
export function computeWorld(depts: Department[]): WorldLayout {
  const cols = Math.max(1, ...depts.map((d) => d.col + 1));
  const rows = Math.max(1, ...depts.map((d) => d.row + 1));
  const sizeOf = (c: number, r: number) => ({ width: M * 2 + c * RW + (c - 1) * GAP, height: M * 2 + LOBBY_H + r * (RH + GAP) });
  const world = sizeOf(cols, rows);
  return {
    ...world,
    view: sizeOf(Math.min(cols, VIEW_ZONES.cols), Math.min(rows, VIEW_ZONES.rows)),
    lobby: { x: M, y: M, width: world.width - M * 2, height: LOBBY_H - 6 },
    zones: depts.map((dept, index) => ({
      dept,
      index,
      code: String.fromCharCode(65 + dept.col) + (dept.row + 1),
      ox: M + dept.col * (RW + GAP),
      oy: M + LOBBY_H + dept.row * (RH + GAP),
    })),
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
