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
/** 工場で Claude がいるところ。lounge は、エピックが見守る横の休憩スペース */
export type Place = JobKind | 'lounge';
const KINDS: JobKind[] = ['todo', 'doing', 'review'];

/** 持ち場の大きさの下限と、奥の壁・手前のベルトコンベアの高さ */
const W = 104;
const H = 128;
export const WALL = 40;
export const BELT = 26;
/** 1人ぶんの幅（道具の分も入る）と、列の間隔 */
const CELL = 46;
const LINE = 28;
/** 横にずらす列の、ずらす幅（❗ の分も避ける） */
const ASIDE = 18;
/** 休憩スペースの1列の幅、1席ぶんの高さの下限、1列に並べる席の数 */
const LOUNGE_W = 46;
const SEAT_H = 46;
const LOUNGE_ROWS = 4;
const loungeCols = (count: number) => Math.ceil(count / LOUNGE_ROWS);
/** 枠の高さが自動のときに見込む縦横比 */
const AUTO_RATIO = 0.45;

/** 持ち場の人数を、段ごとに分けたもの（Jira の階層：エピック → タスク → サブタスク → そのほか） */
export type Tiers = number[];
/** 親子の線が無い、このアプリのタスクの段 */
export const LOCAL_TIER = 3;
const perLine = (width: number) => Math.max(1, Math.floor((width - 12) / CELL));
/** 列ごとの人数。段の変わり目では列を変える。aside は、同じ段の前の列と横にずらす列（親子の線が、関係の無い Claude の上を通らないように） */
const linesOf = (width: number, tiers: Tiers): { n: number; aside: boolean }[] => {
  const per = perLine(width);
  return tiers.flatMap((count, tier) =>
    Array.from({ length: Math.ceil(count / per) }, (_, i) => {
      const n = Math.min(per, count - i * per);
      return { n, aside: tier < LOCAL_TIER && i % 2 === 1 && n === per };
    }),
  );
};

/**
 * タスクの工場の配置。持ち場を進む順に並べる（横に3つか、縦に3つ。枠に大きく映るほう）。
 * crews は持ち場ごとの人数、watchers は横で見守るエピックの数（いれば左に休憩スペースを足す）。ratio と fixed は computeWorld と同じ
 */
export function computeFactory(ratio: number, fixed: boolean, crews: Tiers[] = [], watchers = 0): WorldLayout {
  const side = loungeCols(watchers) * LOUNGE_W;
  const seats = watchers ? M * 2 + WALL + Math.min(watchers, LOUNGE_ROWS) * SEAT_H + 10 : 0;
  const lines = Math.max(0, ...crews.map((c) => linesOf(W, c).length));
  const plan = [KINDS.length, 1]
    .map((cols) => ({ cols, rows: KINDS.length / cols, width: M * 2 + side + cols * W, height: Math.max(seats, M * 2 + (KINDS.length / cols) * (H + Math.max(0, lines - 2) * LINE)) }))
    .reduce((a, b) => {
      const r = Math.max(ratio, fixed ? 0 : AUTO_RATIO);
      const scale = (p: { width: number; height: number }) => Math.min(1 / p.width, r / p.height);
      return scale(b) > scale(a) ? b : a;
    });
  // 余る分は、持ち場を横か縦に広げて埋める
  const wide = fixed && ratio > 0 ? Math.max(plan.width, Math.floor(plan.height / ratio)) : plan.width;
  const w = Math.floor((wide - M * 2 - side) / plan.cols);
  const width = M * 2 + side + w * plan.cols;
  const height = Math.max(plan.height, Math.floor(width * ratio));
  const h = Math.floor((height - M * 2) / plan.rows);
  return {
    width,
    height,
    cols: plan.cols,
    roomHeight: h,
    zones: [],
    halls: [],
    stations: KINDS.map((kind, i) => ({ kind, x: M + side + (i % plan.cols) * w, y: M + Math.floor(i / plan.cols) * h, width: w, height: h })),
    ...(watchers ? { lounge: { x: M, y: M, width: side, height: h * plan.rows } } : {}),
  };
}

/** 持ち場にいるそれぞれの立ち位置（足元）。上の段から順に並べる */
export function crewSpots(s: Station, tiers: Tiers): Point[] {
  const lines = linesOf(s.width, tiers);
  const top = s.y + WALL + 24;
  const room = s.height - WALL - 24 - BELT - 8;
  const step = lines.length > 1 ? Math.min(LINE + 8, room / (lines.length - 1)) : 0;
  const first = top + (room - step * (lines.length - 1)) / 2;
  return lines.flatMap(({ n, aside }, line) => {
    const shift = aside ? Math.min(ASIDE, s.width / n / 2 - 10) : 0;
    return Array.from({ length: n }, (_, i) => ({ x: Math.round(s.x + (s.width * (i + 0.5)) / n + shift), y: Math.round(first + line * step) }));
  });
}

/** 休憩スペースの席（足元）。右に小さなテーブルが入る */
export function loungeSpots(b: Box, count: number): Point[] {
  const cols = loungeCols(count);
  const rows = Math.min(count, LOUNGE_ROWS);
  const cell = (b.height - WALL - 10) / rows;
  return Array.from({ length: count }, (_, i) => ({ x: Math.round(b.x + (b.width / cols) * Math.floor(i / rows) + 22), y: Math.round(b.y + WALL + cell * ((i % rows) + 0.5) + 16) }));
}

/** 見守りの過ごし方。ゲーム → コーヒー → 工場を眺める、をくり返す（席ごとにずらす） */
export type Pastime = 'game' | 'coffee' | 'watch';
export function pastime(now: number, seat: number): Pastime {
  const t = (now + seat * 5_000) % 18_000;
  return t < 9_000 ? 'game' : t < 14_000 ? 'coffee' : 'watch';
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

/** 段の番号の並び → 段ごとの人数 */
export function tierCounts(tiers: number[]): Tiers {
  const counts: Tiers = [];
  for (const t of tiers) counts[t] = (counts[t] ?? 0) + 1;
  return Array.from(counts, (n) => n ?? 0);
}
