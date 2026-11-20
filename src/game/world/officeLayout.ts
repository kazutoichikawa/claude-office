import type { ActKind, Department, FurnitureKey } from '../../domain/types';
import { SEATS_PER_DEPARTMENT } from '../../domain/rules';

/** 外壁 / 部屋の幅・高さ / 廊下の幅 */
export const M = 8;
export const RW = 184;
export const RH = 188;
export const GAP = 16;

/** 1つの席：机の中心 X と、前列からの縦のずれ（部屋内座標） */
export interface Seat {
  x: number;
  dy: number;
}

/** 列ごとの縦のずれ（前列・中列・後列） */
const ROW_DY = [0, 40, 80];
/** 1列4席の机の中心 X。中央寄りから埋まる順 */
const COL_X = [70, 114, 26, 158];

/** 1部屋の席。1列4席 × 3列（4・4・2席）。1人目は前列の中央寄りに座り、前の列から順に埋まる */
export const SEATS: Seat[] = [
  ...COL_X.map((x) => ({ x, dy: ROW_DY[0] })),
  ...COL_X.map((x) => ({ x, dy: ROW_DY[1] })),
  { x: 70, dy: ROW_DY[2] },
  { x: 114, dy: ROW_DY[2] },
];
export const MAX_SEATS = SEATS.length;
if (MAX_SEATS !== SEATS_PER_DEPARTMENT) {
  throw new Error(`席の数（${MAX_SEATS}）と部署の上限（${SEATS_PER_DEPARTMENT}）が一致しません`);
}

/** 前列の Claude の胴体の下端 Y。机の奥で手前を向いて座り、机の左半分に着く */
export const SEAT_Y = 65;
/** 机の中心から Claude の位置までのずれ */
export const SEAT_OFFSET_X = -8;

export type Rect = [number, number, number, number];

const FURNITURE_RECT: Record<Exclude<FurnitureKey, 'desk'>, Rect> = {
  shelf: [8, 12, 40, 22],
  board: [104, 11, 46, 23],
  cab: [154, 12, 24, 28],
};

const PROMPT: Record<FurnitureKey, { label: string; x: number; y: number }> = {
  shelf: { label: '本を調べる', x: 28, y: 24 },
  board: { label: '確認する', x: 127, y: 23 },
  cab: { label: '書類を開く', x: 164, y: 26 },
  desk: { label: 'PCを使う', x: 0, y: 52 }, // x は席ごと
};

/** 行動 → 使う家具 */
export const ACT_FURNITURE: Partial<Record<ActKind, FurnitureKey>> = {
  read: 'shelf', file: 'cab', type: 'desk', error: 'desk', check: 'board',
};

/** ハイライト枠（部屋内座標） */
export function furnitureRect(key: FurnitureKey, seat: number): Rect {
  const st = SEATS[seat];
  return key === 'desk' ? [st.x - 20, 52 + st.dy, 40, 30] : FURNITURE_RECT[key];
}

/** 「X ○○する」プロンプト（部屋内座標） */
export function furniturePrompt(key: FurnitureKey, seat: number) {
  const p = PROMPT[key];
  const st = SEATS[seat];
  return key === 'desk' ? { label: p.label, x: st.x, y: p.y + st.dy } : { label: p.label, x: p.x, y: p.y };
}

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
}

/** 表示枠に一度に入れる部署の数（横・縦） */
export const VIEW_ZONES = { cols: 2, rows: 2 };

/** 部署の col/row からオフィス全体の大きさと各部屋の位置を計算する */
export function computeWorld(depts: Department[]): WorldLayout {
  const cols = Math.max(1, ...depts.map((d) => d.col + 1));
  const rows = Math.max(1, ...depts.map((d) => d.row + 1));
  const sizeOf = (c: number, r: number) => ({ width: M * 2 + c * RW + (c - 1) * GAP, height: M * 2 + r * (RH + GAP) });
  const world = sizeOf(cols, rows);
  return {
    ...world,
    view: sizeOf(Math.min(cols, VIEW_ZONES.cols), Math.min(rows, VIEW_ZONES.rows)),
    zones: depts.map((dept, index) => ({
      dept,
      index,
      code: String.fromCharCode(65 + dept.col) + (dept.row + 1),
      ox: M + dept.col * (RW + GAP),
      oy: M + dept.row * (RH + GAP),
    })),
  };
}

/** Claude 1体ぶんの演出状態（画面が光る・本が飛び出る など） */
export interface AgentFx {
  act: ActKind | 'idle';
  highlight: FurnitureKey | null;
  screen: boolean;
  err: boolean;
  boardTicks: number;
  boardT0: number;
  boardDur: number;
}

export const createAgentFx = (): AgentFx => ({
  act: 'idle', highlight: null, screen: false, err: false, boardTicks: 0, boardT0: 0, boardDur: 1,
});
