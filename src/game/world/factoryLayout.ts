import { M, type Box, type WorldLayout } from '@/game/world/officeLayout';
import type { Point } from '@/domain/hallWalk';
import type { TaskStatus } from '@/domain/types';

/** 工場にいる Claude の zoneId（部署の ID とは重ならない） */
export const FACTORY_ID = '__factory__';

/** 持ち場（完了したら退場するので、完了の持ち場は無い） */
export type JobKind = Exclude<TaskStatus, 'done'>;
export interface Station extends Box {
  kind: JobKind;
}
const KINDS: JobKind[] = ['todo', 'doing', 'review'];

/** 持ち場の大きさの下限と、奥の壁・手前のベルトコンベアの高さ */
const W = 104;
const H = 128;
export const WALL = 40;
export const BELT = 26;
/** 1人ぶんの幅（道具の分も入る）と、列の間隔 */
const CELL = 46;
const LINE = 28;
/** 枠の高さが自動のときに見込む縦横比 */
const AUTO_RATIO = 0.45;

const linesOf = (width: number, count: number) => Math.ceil(count / Math.max(1, Math.floor((width - 12) / CELL)));

/**
 * タスクの工場の配置。持ち場を進む順に並べる（横に3つか、縦に3つ。枠に大きく映るほう）。
 * crowd はいちばん混んでいる持ち場の人数。ratio と fixed は computeWorld と同じ
 */
export function computeFactory(ratio: number, fixed: boolean, crowd = 0): WorldLayout {
  const plan = [KINDS.length, 1]
    .map((cols) => ({ cols, rows: KINDS.length / cols, width: M * 2 + cols * W, height: M * 2 + (KINDS.length / cols) * (H + Math.max(0, linesOf(W, crowd) - 2) * LINE) }))
    .reduce((a, b) => {
      const r = Math.max(ratio, fixed ? 0 : AUTO_RATIO);
      const scale = (p: { width: number; height: number }) => Math.min(1 / p.width, r / p.height);
      return scale(b) > scale(a) ? b : a;
    });
  // 余る分は、持ち場を横か縦に広げて埋める
  const wide = fixed && ratio > 0 ? Math.max(plan.width, Math.floor(plan.height / ratio)) : plan.width;
  const w = Math.floor((wide - M * 2) / plan.cols);
  const width = M * 2 + w * plan.cols;
  const height = Math.max(plan.height, Math.floor(width * ratio));
  const h = Math.floor((height - M * 2) / plan.rows);
  return {
    width,
    height,
    cols: plan.cols,
    roomHeight: h,
    zones: [],
    halls: [],
    stations: KINDS.map((kind, i) => ({ kind, x: M + (i % plan.cols) * w, y: M + Math.floor(i / plan.cols) * h, width: w, height: h })),
  };
}

/** 持ち場にいる count 人それぞれの立ち位置（足元） */
export function crewSpots(s: Station, count: number): Point[] {
  const per = Math.max(1, Math.floor((s.width - 12) / CELL));
  const lines = Math.ceil(count / per);
  const top = s.y + WALL + 24;
  const room = s.height - WALL - 24 - BELT - 8;
  const step = lines > 1 ? Math.min(LINE + 8, room / (lines - 1)) : 0;
  const first = top + (room - step * (lines - 1)) / 2;
  return Array.from({ length: count }, (_, i) => {
    const line = Math.floor(i / per);
    const inLine = Math.min(per, count - line * per);
    return { x: Math.round(s.x + (s.width * ((i % per) + 0.5)) / inLine), y: Math.round(first + line * step) };
  });
}

/** 完了した Claude が出ていくところ（最後の持ち場の奥の、出荷口の前） */
export const exitOf = (stations: Station[]): Point => {
  const s = stations[stations.length - 1];
  return { x: s.x + s.width - 20, y: s.y + WALL + 2 };
};
/** 出荷口の付近。ここに Claude を落とすと完了（持ち場に並ぶ Claude の足元にはかからない） */
export const exitArea = (stations: Station[]): Box => {
  const s = stations[stations.length - 1];
  return { x: s.x + s.width - 46, y: s.y, width: 46, height: WALL + 18 };
};
const within = (b: Box, x: number, y: number) => x >= b.x && x < b.x + b.width && y >= b.y && y < b.y + b.height;
/** その位置に Claude を落としたときのステータス。工場の外なら null */
export const statusAt = (stations: Station[], x: number, y: number): TaskStatus | null =>
  within(exitArea(stations), x, y) ? 'done' : (stations.find((s) => within(s, x, y))?.kind ?? null);
/** 新しく来た Claude が入ってくるところ（最初の持ち場の左端） */
export const entranceOf = (stations: Station[]): Point => ({ x: stations[0].x + 6, y: stations[0].y + stations[0].height - BELT - 6 });

/** 跳んで着地するとプレス機が下りる。lift は跳んでいる高さ、down は下りているか */
export function stamp(now: number, seat: number, busy: boolean): { lift: number; down: boolean } {
  const every = busy ? 620 : 1_500;
  const t = ((now + seat * 190) % every) / Math.min(every, 700);
  return { lift: t < 0.5 ? Math.round(Math.sin(t * 2 * Math.PI) * 5) : 0, down: t >= 0.5 && t < 0.75 };
}
