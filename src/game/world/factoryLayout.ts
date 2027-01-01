import { M, within, type Box, type WorldLayout } from '@/game/world/officeLayout';
import type { Point } from '@/domain/hallWalk';
import type { TaskStatus } from '@/domain/types';

/** 工場にいる Claude の zoneId（部署の ID とは重ならない） */
export const FACTORY_ID = '__factory__';

/** 持ち場（完了したら退場するので、完了の持ち場は無い） */
export type JobKind = Exclude<TaskStatus, 'done'>;
export interface Station extends Box {
  kind: JobKind;
}
/** 工場で Claude がいるところ。lounge は、エピックが指揮する横の監督室 */
export type Place = JobKind | 'lounge';
const KINDS: JobKind[] = ['todo', 'doing', 'review'];

/** 持ち場の大きさの下限と、奥の壁・手前のベルトコンベアの高さ */
const W = 104;
const H = 128;
export const WALL = 40;
export const BELT = 26;
/** 1人ぶんの幅（道具の分も入る）。子（サブタスク）は小さい */
const CELL = 46;
const KID = 34;
/** 足元から上に要る高さ（体・王冠・名札）と、最後の足元から下に空ける高さ */
const HEAD_UP = 28;
const KID_UP = 20;
const FOOT = 8;
/** 親の足元から子の足元、子どうしの列の間隔（子の名札と吹き出しが、親の体にかからない高さ） */
const KID_LINE = 29;
/** 監督室の幅と、エピック1人の席の高さ */
const LOUNGE_W = 56;
const SEAT_H = 48;
/** 持ち場を縦に積むときの、1つの班の幅の下限 */
const LANE_W = 80;
/** 班と班を区切るベルトコンベアの太さ（横に流れるとき・縦に流れるとき） */
const ACROSS_BELT = 24;
const DOWN_BELT = 18;
/** 枠の高さが自動のときに見込む縦横比 */
const AUTO_RATIO = 0.45;

/** 階層の段：エピック → タスク → サブタスク → このアプリのタスク */
export const KID_TIER = 2;
export const LOCAL_TIER = 3;

/** 工場にいる1人の、立つところを決めるもと。lane はエピックのキー（無ければ空）、key は自分のチケット、above は親のチケット */
export interface CrewPlace {
  kind: Place;
  tier: number;
  lane: string;
  key: string;
  above: string | null;
}
/** 近くに固まる親子。head がいなければ、親が別の持ち場にいるサブタスクだけ */
interface Cluster<Head, Kids> {
  head: Head;
  kids: Kids;
}
/** 班（エピックごと）の人数。cells は、持ち場ごとの固まり */
export interface LaneShape {
  key: string;
  epic: boolean;
  cells: Cluster<boolean, number>[][];
}
/** 工場を分ける班の帯。帯と帯のあいだにベルトコンベアが流れる。持ち場が横に並ぶなら横の帯、縦に積まれるなら縦の帯 */
export interface Lane extends Box {
  key: string;
}

/** 班ごと・持ち場ごとに、親子を固める（値は crew の番号）。班は出てきた順で、エピックの無い人の班は最後 */
function gather(crew: CrewPlace[]): Map<string, { epic: number | null; cells: Cluster<number | null, number[]>[][] }> {
  const lanes = new Map([...new Set(crew.map((c) => c.lane))].sort((a, b) => Number(!a) - Number(!b)).map((key) => {
    const epic = crew.findIndex((c) => c.lane === key && c.kind === 'lounge');
    return [key, { epic: epic < 0 ? null : epic, cells: KINDS.map((): Cluster<number | null, number[]>[] => []) }];
  }));
  const parents = new Map<string, Cluster<number | null, number[]>>();
  const at = (c: CrewPlace, key: string | null) => `${c.lane}|${c.kind}|${key}`;
  const add = (c: CrewPlace, head: number | null, key: string | null) => {
    const cluster = { head, kids: [] };
    if (c.kind !== 'lounge') lanes.get(c.lane)?.cells[KINDS.indexOf(c.kind)].push(cluster);
    if (key) parents.set(at(c, key), cluster);
    return cluster;
  };
  for (const [i, c] of crew.entries()) if (c.kind !== 'lounge' && c.tier !== KID_TIER) add(c, i, c.key);
  for (const [i, c] of crew.entries()) if (c.kind !== 'lounge' && c.tier === KID_TIER) (parents.get(at(c, c.above)) ?? add(c, null, c.above)).kids.push(i);
  return lanes;
}

export function laneShapes(crew: CrewPlace[]): LaneShape[] {
  return [...gather(crew)].map(([key, { epic, cells }]) => ({
    key,
    epic: epic !== null,
    cells: cells.map((cell) => cell.map((c) => ({ head: c.head !== null, kids: c.kids.length }))),
  }));
}

/** 幅 width の中に固まりを並べる。親が奥、子がすぐ手前。入りきらなければ手前の列へ。y は上端からの足元 */
function layoutCell(width: number, clusters: Cluster<boolean, number>[]): { height: number; spots: { head: Point; kids: Point[] }[] } {
  const room = width - 12;
  const per = Math.max(1, Math.floor(room / KID));
  const wide = (c: Cluster<boolean, number>) => Math.max(c.head ? CELL : 0, Math.min(c.kids, per) * KID);
  const bands: Cluster<boolean, number>[][] = [];
  let used = 0;
  for (const c of clusters) {
    if (!bands.length || used + wide(c) > room) {
      bands.push([]);
      used = 0;
    }
    bands[bands.length - 1].push(c);
    used += wide(c);
  }
  let top = 0;
  const spots = bands.flatMap((band) => {
    const head = band.some((c) => c.head);
    const first = top + (head ? HEAD_UP + KID_LINE : KID_UP);
    const lines = Math.max(...band.map((c) => Math.ceil(c.kids / per)));
    const y = top + HEAD_UP;
    top = first + (lines - 1) * KID_LINE + FOOT;
    const gap = (width - band.reduce((sum, c) => sum + wide(c), 0)) / band.length;
    let left = 0;
    return band.map((c) => {
      const x = left + (gap + wide(c)) / 2;
      left += gap + wide(c);
      const kids = Array.from({ length: c.kids }, (_, i) => {
        const line = Math.floor(i / per);
        const n = Math.min(per, c.kids - line * per);
        return { x: x + ((i % per) - (n - 1) / 2) * KID, y: first + line * KID_LINE };
      });
      return { head: { x, y }, kids };
    });
  });
  return { height: top, spots };
}
const cellHeight = (width: number, cell: Cluster<boolean, number>[]) => layoutCell(width, cell).height;
/** 横の帯の中で、人の並びに要る高さ。いちばん人の多い持ち場に合わせる。親と離れたサブタスクがいれば、親より手前に置く分も入れる */
const contentHeight = (width: number, cells: Cluster<boolean, number>[][]) => {
  const all = cells.flat();
  const apart = all.some((c) => c.head) && all.some((c) => !c.head);
  return Math.max(apart ? HEAD_UP + KID_LINE + FOOT : 0, ...cells.map((c) => cellHeight(width, c)));
};
const laneHeight = (width: number, l: LaneShape) => Math.max(l.epic ? SEAT_H : 0, contentHeight(width, l.cells));
const sum = (ns: number[]) => ns.reduce((a, b) => a + b, 0);

/**
 * タスクの工場の配置。持ち場を進む順に並べる（横に3つか、縦に3つ。枠に大きく映るほう）。
 * エピックごとの班（lanes）は、持ち場をまたぐ帯になる。エピックがいれば、帯の端に監督室を足す。ratio と fixed は computeWorld と同じ
 */
export function computeFactory(ratio: number, fixed: boolean, lanes: LaneShape[] = []): WorldLayout {
  const lounge = lanes.some((l) => l.epic);
  const side = lounge ? LOUNGE_W : 0;
  const strip = lounge ? WALL + SEAT_H : 0;
  const tall = (width: number) => Math.max(0, ...lanes.flatMap((l) => l.cells.map((c) => cellHeight(width, c))));
  const between = Math.max(0, lanes.length - 1);
  const narrow = Math.max(W, lanes.length * LANE_W + between * DOWN_BELT);
  const plan = [
    { cols: 3, rows: 1, side, top: 0, width: M * 2 + side + 3 * W, height: M * 2 + Math.max(H, WALL + BELT + sum(lanes.map((l) => laneHeight(W, l))) + between * ACROSS_BELT) },
    { cols: 1, rows: 3, side: 0, top: strip, width: M * 2 + narrow, height: M * 2 + strip + 3 * Math.max(H, WALL + BELT + tall((narrow - between * DOWN_BELT) / Math.max(1, lanes.length))) },
  ].reduce((a, b) => {
    const r = Math.max(ratio, fixed ? 0 : AUTO_RATIO);
    const scale = (p: { width: number; height: number }) => Math.min(1 / p.width, r / p.height);
    return scale(b) > scale(a) ? b : a;
  });
  // 余る分は、持ち場を横か縦に広げて埋める
  const wide = fixed && ratio > 0 ? Math.max(plan.width, Math.floor(plan.height / ratio)) : plan.width;
  const w = Math.floor((wide - M * 2 - plan.side) / plan.cols);
  const width = M * 2 + plan.side + w * plan.cols;
  const height = Math.max(plan.height, Math.floor(width * ratio));
  const h = Math.floor((height - M * 2 - plan.top) / plan.rows);
  const across = plan.cols === 3;
  // 帯の太さ。余りは等しく分ける
  const belt = across ? ACROSS_BELT : DOWN_BELT;
  const base = lanes.map((l) => (across ? laneHeight(w, l) : 0));
  const spare = ((across ? h - WALL - BELT : w) - between * belt - sum(base)) / Math.max(1, lanes.length);
  let edge = across ? M + WALL : M;
  const boxes = lanes.map(({ key }, i): Lane => {
    const from = Math.round(edge);
    edge += base[i] + spare;
    const size = Math.round(edge) - from;
    edge += belt;
    return { key, ...(across ? { x: M, y: from, width: width - M * 2, height: size } : { x: from, y: M, width: size, height: plan.top + h * 3 }) };
  });
  return {
    width,
    height,
    cols: plan.cols,
    roomHeight: h,
    zones: [],
    halls: [],
    stations: KINDS.map((kind, i) => ({ kind, x: M + plan.side + (i % plan.cols) * w, y: M + plan.top + Math.floor(i / plan.cols) * h, width: w, height: h })),
    lanes: boxes,
    ...(lounge ? { lounge: across ? { x: M, y: M, width: side, height: h } : { x: M, y: M, width: w, height: strip } } : {}),
  };
}

/** 班の帯のうち、部屋（持ち場か監督室）の床にかかるところ */
export function laneFloor(world: WorldLayout, lane: Box, room: Box): Box {
  if (world.cols === 3) return { x: room.x, y: lane.y, width: room.width, height: lane.height };
  return { x: lane.x, y: room.y + WALL, width: lane.width, height: room.height - WALL - (room === world.lounge ? 0 : BELT) };
}

/** それぞれの立ち位置（足元。エピックは席）。班がまだ配置に無ければ null */
export function crewSpots(world: WorldLayout, crew: CrewPlace[]): (Point | null)[] {
  const out: (Point | null)[] = crew.map(() => null);
  const { stations = [], lounge } = world;
  const round = (p: Point): Point => ({ x: Math.round(p.x), y: Math.round(p.y) });
  for (const [key, { epic, cells }] of gather(crew)) {
    const lane = world.lanes?.find((l) => l.key === key);
    if (!lane) continue;
    if (epic !== null && lounge) {
      const b = laneFloor(world, lane, lounge);
      out[epic] = round({ x: b.x + b.width / 2 - 2, y: b.y + b.height / 2 + 16 });
    }
    const shapes = cells.map((cell) => cell.map((c) => ({ head: c.head !== null, kids: c.kids.length })));
    const { width } = laneFloor(world, lane, stations[0]);
    const plans = shapes.map((shape) => layoutCell(width, shape));
    const content = contentHeight(width, shapes);
    for (const [i, cell] of cells.entries()) {
      const b = laneFloor(world, lane, stations[i]);
      const { height, spots } = plans[i];
      // 横の帯では、親を奥、親と離れたサブタスクを手前にそろえる
      const space = world.cols === 3 ? content : height;
      const top = b.y + Math.max(0, b.height - space) / 2 + (cell.some((c) => c.head !== null) ? 0 : space - height);
      for (const [k, { head, kids }] of cell.entries()) {
        if (head !== null) out[head] = round({ x: b.x + spots[k].head.x, y: top + spots[k].head.y });
        for (const [n, kid] of kids.entries()) out[kid] = round({ x: b.x + spots[k].kids[n].x, y: top + spots[k].kids[n].y });
      }
    }
  }
  return out;
}

/** 指揮のしかた。指示棒を振る → メガホンで呼びかける → 進み具合を確かめる、をくり返す（席ごとにずらす） */
export type Command = 'point' | 'call' | 'check';
export function commandAt(now: number, seat: number): Command {
  const t = (now + seat * 5_000) % 18_000;
  return t < 8_000 ? 'point' : t < 13_000 ? 'call' : 'check';
}
/** 指示棒の向き。0=水平 〜 2=高く上げる。振り下ろしたときに体も動く */
export const batonAt = (now: number): number => [2, 1, 0, 1][Math.floor(now / 260) % 4];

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
/** その位置にある持ち場のステータス。持ち場の外（エピックの監督室など）なら null */
export const stationAt = (stations: Station[], x: number, y: number): JobKind | null => stations.find((s) => within(s, x, y))?.kind ?? null;
/** その位置に Claude を落としたときのステータス。工場の外なら null */
export const statusAt = (stations: Station[], x: number, y: number): TaskStatus | null =>
  within(exitArea(stations), x, y) ? 'done' : stationAt(stations, x, y);
/** 新しく来た Claude が入ってくるところ（最初の持ち場の左端） */
export const entranceOf = (stations: Station[]): Point => ({ x: stations[0].x + 6, y: stations[0].y + stations[0].height - BELT - 6 });

/** 跳んで着地するとプレス機が下りる。lift は跳んでいる高さ、down は下りているか */
export function stamp(now: number, seat: number, busy: boolean): { lift: number; down: boolean } {
  const every = busy ? 620 : 1_500;
  const t = ((now + seat * 190) % every) / Math.min(every, 700);
  return { lift: t < 0.5 ? Math.round(Math.sin(t * 2 * Math.PI) * 5) : 0, down: t >= 0.5 && t < 0.75 };
}
