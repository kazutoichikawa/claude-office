import type { ActKind, Department, FurnitureKey } from '../../domain/types';

/** 外壁 / 部屋の幅・高さ / 廊下の幅 */
export const M = 8;
export const RW = 184;
export const RH = 188;
export const GAP = 16;
/** 部屋の並びの下にある広場（未配属の Claude が歩く）の高さ。人数が増えると LOBBY_ROW ずつ高くなる */
const LOBBY_H = 58;
const LOBBY_ROW = 36;
/** 広場で1人が歩くのに最低限ほしい幅（名札が隣と重ならないように） */
const LOBBY_CELL = 58;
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
  /** 画面に出す表示枠の大きさ（縦は最大で VIEW_ROWS 段分）。全体がこれより大きければスクロールで動かす */
  view: { width: number; height: number };
  zones: ZoneLayout[];
  /** 未配属の Claude が歩く広場 */
  lobby: Box;
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** 部署の部屋の中で Claude の足元が動ける範囲。奥の家具と、左右・手前の壁ぎわの家具にかからないようにする */
export const roomWalk = (z: ZoneLayout): Box => ({ x: z.ox + 33, y: z.oy + 56, width: RW - 66, height: RH - 56 - 28 });

/** 広場の中で Claude の足元（胴体の下端）が動ける範囲。上は名札と吹き出しが切れないように空ける */
export const lobbyWalk = (l: Box): Box => ({ x: l.x + 10, y: l.y + 36, width: l.width - 20, height: l.height - 44 });

const lobbyCols = (width: number) => Math.max(1, Math.floor((width - 20) / LOBBY_CELL));

/** 広場にいる count 人それぞれの歩く範囲。少なければ広く、多ければ段に分けて、名札が重ならないようにする */
export function lobbyCells(lobby: Box, count: number): Box[] {
  const area = lobbyWalk(lobby);
  const rows = Math.ceil(count / lobbyCols(lobby.width));
  return Array.from({ length: count }, (_, i) => {
    const row = i % rows;
    const inRow = Math.ceil((count - row) / rows);
    const width = area.width / inRow;
    // 名札の幅の分だけ、隣との境から離れて歩く
    const margin = inRow > 1 ? Math.min(width / 2 - 4, 20) : 0;
    return {
      x: area.x + Math.floor(i / rows) * width + margin,
      y: area.y + row * LOBBY_ROW,
      width: width - margin * 2,
      height: rows > 1 ? 10 : area.height,
    };
  });
}

/** 表示枠に一度に入れる部屋の段数 */
const VIEW_ROWS = 2;

/** 部署（並び順）を左上から columns 列に並べ、広場にいる人数と合わせて、オフィス全体の大きさと各部屋の位置を計算する */
export function computeWorld(depts: Department[], columns: number, lobbyCount = 0): WorldLayout {
  const cols = Math.min(columns, Math.max(1, depts.length));
  const rows = Math.max(1, Math.ceil(depts.length / cols));
  const lobbyRows = Math.max(1, Math.ceil(lobbyCount / lobbyCols(cols * RW + (cols - 1) * GAP)));
  const lobbyH = LOBBY_H + (lobbyRows - 1) * LOBBY_ROW;
  const sizeOf = (c: number, r: number) => ({ width: M * 2 + c * RW + (c - 1) * GAP, height: M * 2 + lobbyH + r * (RH + GAP) });
  const world = sizeOf(cols, rows);
  return {
    ...world,
    view: sizeOf(cols, Math.min(rows, VIEW_ROWS)),
    lobby: { x: M, y: M + rows * (RH + GAP), width: world.width - M * 2, height: lobbyH },
    zones: depts.map((dept, index) => {
      const col = index % cols;
      const row = Math.floor(index / cols);
      return { dept, index, code: String.fromCharCode(65 + col) + (row + 1), ox: M + col * (RW + GAP), oy: M + row * (RH + GAP) };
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
