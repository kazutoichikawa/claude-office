import type { Agent } from '@/game/objects/Agent';
import { batonAt, BELT, commandAt, exitArea, exitOf, laneFloor, stamp, WALL, type JobKind, type Station } from '@/game/world/factoryLayout';
import type { Box, WorldLayout } from '@/game/world/officeLayout';
import { fillRect, glow, type G } from '@/game/world/paint';
import { TASK_STATUS_LOOK } from '@/domain/taskPlan';

/** Jira のチケットの親と子（Claude の ID）。color は親子ごとの色 */
export interface FamilyLink {
  parent: string;
  child: string;
  color: string;
}

type Rect = (x: number, y: number, w: number, h: number, col: string, a?: number) => void;

const DARK = '#2b3040';
const STEEL = '#8d97ad';
const STEEL_LIGHT = '#b9c2d4';
const BOX = '#c79a63';
const BOX_TAPE = '#e6c793';
const SHADE = '#000000';

/** タスクの工場。持ち場ごとの壁の設備・床・ベルトコンベアと、Claude それぞれの道具を描く（毎フレーム描き直す） */
export class FactoryFloor {
  constructor(private readonly g: G, private readonly stations: Station[], private readonly world: WorldLayout) {}

  /** drop は、ドラッグ中の Claude を落とす先のステータス（光らせる） */
  draw(agents: Agent[], now: number, drop: string | null, family: FamilyLink[], agent: (id: string) => Agent | undefined): void {
    const last = this.stations.length - 1;
    for (const [i, s] of this.stations.entries()) {
      const r: Rect = (x, y, w, h, col, a = 1) => fillRect(this.g, s.x + x, s.y + y, w, h, col, a);
      const busy = agents.some((a) => a.job?.kind === s.kind && a.job.busy);
      this.drawRoom(r, s, i, now);
      MACHINES[s.kind](r, s.width, now, busy);
      if (i === last) this.drawShutter(drop === 'done' || agents.some((a) => a.leaving));
    }
    if (this.world.lounge) this.drawLounge(this.world.lounge, now);
    this.drawLanes(now);
    const parents = [...new Set(family.map((l) => l.parent))];
    for (const l of family) this.drawFamily(l, agent, parents.indexOf(l.parent) % 3);
    for (const a of agents) {
      this.drawTool(a, now);
      this.drawHaste(a, now);
      if (a.paidAt !== null) this.drawPay(a, now - a.paidAt);
    }
    if (drop === 'done') glow(this.g, exitArea(this.stations), '#3ddc84');
    else {
      const s = this.stations.find((x) => x.kind === drop);
      if (s) glow(this.g, s);
    }
  }

  /** 床・壁・持ち場の境目の線と、手前のベルトコンベア */
  private drawRoom(r: Rect, s: Station, index: number, now: number): void {
    const { width: w, height: h, kind } = s;
    const color = TASK_STATUS_LOOK[kind].color;
    for (let y = WALL; y < h; y += 16)
      for (let x = 0; x < w; x += 16) r(x, y, Math.min(16, w - x), Math.min(16, h - y), ((x + y - WALL) >> 4) & 1 ? '#6a7083' : '#666c7f');
    // 波板の壁と、ステータスの色の帯
    r(0, 0, w, WALL, '#4b5368');
    for (let x = 3; x < w; x += 6) r(x, 0, 1, WALL - 4, '#434a5e');
    r(0, WALL - 4, w, 4, '#363c4e');
    r(0, WALL - 5, w, 2, color);
    // 黄色と黒の境目
    if (s.x > this.stations[0].x) for (let y = WALL; y < h - BELT; y += 8) { r(-1, y, 2, 4, '#f2b84b'); r(-1, y + 4, 2, 4, DARK); }
    this.drawBelt(s.x, s.y + h - BELT, w, now, kind, index * 13);
  }

  /** ベルトコンベア（右へ流れる）。上端は y。荷物は、進むほど形になっていく。shift は荷物の位置のずれで、持ち場をまたいでも間隔がそろうようにする */
  private drawBelt(left: number, y: number, w: number, now: number, kind: JobKind, shift: number): void {
    const r: Rect = (dx, dy, dw, dh, col, a = 1) => fillRect(this.g, left + dx, y + 6 + dy, dw, dh, col, a);
    r(0, 11, w, 3, SHADE, 0.25);
    r(0, 0, w, 9, '#3a4052'); r(0, 0, w, 1, STEEL_LIGHT); r(0, 8, w, 3, STEEL);
    const move = Math.floor(now / 90);
    for (let x = (move % 8) - 8; x < w; x += 8) if (x >= 0) r(x, 2, 1, 5, '#565e75');
    for (let x = 6; x + 3 <= w; x += 16) r(x, 11, 3, 5, STEEL);
    const at = (move + shift) % (w + 12) - 12;
    if (at >= 0 && at <= w - 9) PRODUCTS[kind](r, at, -7);
  }

  /** 縦に流れるベルトコンベア（下へ）。持ち場が縦に積まれているときの、班の区切り */
  private drawDownBelt(left: number, y: number, h: number, now: number, kind: JobKind, shift: number): void {
    const r: Rect = (dx, dy, dw, dh, col, a = 1) => fillRect(this.g, left + dx, y + dy, dw, dh, col, a);
    r(3, 0, 13, h, SHADE, 0.25);
    r(2, 0, 13, h, '#3a4052'); r(2, 0, 2, h, STEEL); r(13, 0, 2, h, STEEL); r(2, 0, 1, h, STEEL_LIGHT);
    const move = Math.floor(now / 90);
    for (let k = (move % 8) - 8; k < h; k += 8) if (k >= 0) r(5, k, 7, 1, '#565e75');
    const at = (move + shift) % (h + 12) - 12;
    if (at >= 0 && at <= h - 7) PRODUCTS[kind](r, 4, at);
  }

  /** エピックが指揮する監督室。鉄板の床と、工場の動きを映すモニターのある壁。工場とは黄色と黒の境目で分ける */
  private drawLounge(b: Box, now: number): void {
    const { width: w, height: h } = b;
    const r: Rect = (x, y, dw, dh, col, a = 1) => fillRect(this.g, b.x + x, b.y + y, dw, dh, col, a);
    // 滑り止めの付いた鉄板。角にリベットを打つ
    for (let y = WALL; y < h; y += 16)
      for (let x = 0; x < w; x += 16) {
        const [pw, ph] = [Math.min(16, w - x), Math.min(16, h - y)];
        r(x, y, pw, ph, '#565e72'); r(x, y, pw, 1, '#6b7489'); r(x, y, 1, ph, '#6b7489');
        for (const [dx, dy] of [[4, 5], [10, 5], [7, 10], [13, 10]]) if (dx + 2 < pw && dy < ph) r(x + dx, y + dy, 2, 1, '#717b92');
        if (pw > 2 && ph > 2) r(x + 2, y + 2, 1, 1, '#3d4457');
      }
    // 波板の壁
    r(0, 0, w, WALL, '#454c60');
    for (let x = 3; x < w; x += 6) r(x, 0, 1, WALL - 4, '#3d4457');
    r(0, WALL - 4, w, 4, '#363c4e'); r(0, WALL - 5, w, 2, '#ffd84d');
    // モニター：出来高の棒グラフと、流れる波形
    r(3, 14, 22, 17, DARK); r(4, 15, 20, 14, '#12331f'); r(12, 31, 4, 3, STEEL);
    for (let k = 0; k < 5; k++) {
      const v = 3 + ((Math.floor(now / 900) + k * 3) % 7);
      r(6 + k * 4, 28 - v, 2, v, k % 2 ? '#7dff9b' : '#3f9a5c');
    }
    r(28, 14, 16, 12, DARK); r(29, 15, 14, 10, '#1d3b6f');
    for (let k = 0; k < 12; k++) r(30 + k, 20 - Math.round(Math.sin((k + Math.floor(now / 140)) * 0.9) * 3), 1, 1, '#8fd8ff');
    // 操作盤のボタン
    r(28, 28, 16, 6, STEEL); for (const [k, col] of ['#d9534f', '#ffd84d', '#3ddc84', '#ffffff'].entries()) r(30 + k * 3, 30, 2, 2, col);
    // 稼働を知らせる積み重ねのランプ
    const lamp = Math.floor(now / 700) % 2;
    r(48, 14, 4, 4, '#7a2e2e'); r(48, 18, 4, 4, '#8a6a1f'); r(48, 22, 4, 4, lamp ? '#3ddc84' : '#2c8f57'); r(49, 26, 2, 9, STEEL_LIGHT);
    // 横に並ぶときだけ、最初の持ち場との境目を引く（縦に積むときは、持ち場の壁が境目になる）
    if (this.world.cols === 3) for (let y = WALL; y < h; y += 8) { r(w - 2, y, 2, 4, '#f2b84b'); r(w - 2, y + 4, 2, 4, DARK); }
  }

  /** 指揮台。指示棒・メガホン・チェック表を持ち替えながら、工場へ指示を出す。手に持つものは体の横に描く（体より奥に描かれるため） */
  private drawPodium(a: Agent, { x, y }: { x: number; y: number }, now: number): void {
    const r: Rect = (dx, dy, w, h, col, al = 1) => fillRect(this.g, x + dx, y + dy, w, h, col, al);
    // 黄色と黒の縁の台と、背中側の手すり
    r(-15, 0, 38, 6, '#3d4457'); r(-15, 0, 38, 1, STEEL);
    for (let k = 0; k < 38; k += 4) r(-15 + k, 5, Math.min(4, 38 - k), 2, k % 8 ? DARK : '#f2b84b');
    r(-14, -10, 2, 11, '#f2b84b'); r(-14, -10, 7, 2, '#f2b84b'); r(-14, -5, 7, 1, '#d99a1c');
    // 操作卓。ランプが順に点く
    r(14, -3, 8, 6, STEEL); r(13, -4, 10, 2, STEEL_LIGHT);
    const lit = Math.floor(now / 400) % 3;
    for (const [k, col] of ['#ff5d5d', '#ffd84d', '#3ddc84'].entries()) r(15 + k * 2, 0, 1, 1, k === lit ? col : DARK);
    if (!a.directing) return;
    const command = commandAt(now, a.seat);
    if (command === 'point') {
      // 先の赤い指示棒
      const rise = batonAt(now) / 2;
      for (let k = 0; k < 11; k++) r(7 + k, -6 - Math.round(k * rise), 1, 1, k > 8 ? '#ff5d5d' : '#ffffff');
      r(6, -7, 2, 3, a.color);
    } else if (command === 'call') {
      r(6, -7, 2, 3, a.color);
      r(7, -9, 2, 3, '#ffffff'); r(9, -10, 2, 5, '#ff8a5c'); r(11, -11, 2, 7, '#ff8a5c'); r(13, -12, 1, 9, '#ffffff');
      // 声の波。外へ広がる
      const wave = now % 1_600 < 900 ? Math.floor(now / 150) % 3 : -1;
      for (let k = 0; k <= wave; k++) r(16 + k * 2, -9 - k, 1, 3 + k * 2, '#ffd84d', 1 - k * 0.25);
    } else {
      // チェック表。上から順に印が付く
      r(6, -12, 9, 11, '#8b5a2b'); r(7, -11, 7, 9, '#ffffff'); r(9, -13, 3, 2, STEEL_LIGHT);
      const done = Math.floor(now / 700) % 4;
      for (let k = 0; k < 3; k++) { r(8, -10 + k * 3, 1, 1, k < done ? '#2c8f57' : '#c3cad6'); r(10, -10 + k * 3, 3, 1, '#8b93a8'); }
    }
  }

  /** エピックごとの班を、手前と同じベルトコンベアで区切る。監督室には通さない */
  private drawLanes(now: number): void {
    const { lanes = [], cols } = this.world;
    for (const [i, lane] of lanes.slice(0, -1).entries()) {
      for (const [index, s] of this.stations.entries()) {
        const f = laneFloor(this.world, lane, s);
        const shift = index * 13 + (i + 1) * 37; // 荷物がどの列でも同じところに並ばないように
        if (cols === 3) this.drawBelt(f.x, f.y + f.height, f.width, now, s.kind, shift);
        else this.drawDownBelt(f.x + f.width, f.y, f.height, now, s.kind, shift);
      }
    }
  }

  /** 親子の線。親の足元から、子の頭の上へ折れ線で結ぶ。別の持ち場にいる子へは点線。エピックとのつながりは班の帯でわかるので、線にしない。step は、隣の親の線と重ならないようずらす段 */
  private drawFamily({ parent, child, color }: FamilyLink, agent: (id: string) => Agent | undefined, step: number): void {
    const a = agent(parent);
    const b = agent(child);
    if (!a || !b || a === b || a.leaving || b.leaving || a.held || b.held || a.job?.kind === 'lounge') return;
    const [x1, x2, y1, y2] = [a.x, b.x, a.y + 2, b.y - b.height / 2].map(Math.round);
    const turn = y1 + 2 + step * 2;
    const parts: [number, number, number, number][] = [
      [x1, y1, 1, turn - y1 + 1],
      [Math.min(x1, x2), turn, Math.abs(x2 - x1) + 1, 1],
      [x2, Math.min(turn, y2), 1, Math.abs(y2 - turn) + 1],
    ];
    const far = a.job?.kind !== b.job?.kind;
    // 点線は、2ドットずつ間を空ける
    const dots = far ? parts.flatMap(([x, y, w, h]) => Array.from({ length: Math.ceil(Math.max(w, h) / 4) }, (_, i): [number, number, number, number] => (w > h ? [x + i * 4, y, Math.min(2, w - i * 4), 1] : [x, y + i * 4, 1, Math.min(2, h - i * 4)]))) : parts;
    for (const [x, y, w, h] of dots) fillRect(this.g, x + 1, y + 1, w, h, DARK, 0.45); // 床の色に紛れないよう、影を付ける
    for (const [x, y, w, h] of dots) fillRect(this.g, x, y, w, h, color);
  }

  /** 出荷口。退場する Claude がいるあいだは開く */
  private drawShutter(open: boolean): void {
    const { x, y } = exitOf(this.stations);
    const r: Rect = (dx, dy, w, h, col, a = 1) => fillRect(this.g, x - 12 + dx, y - 30 + dy, w, h, col, a);
    r(0, 0, 24, 28, DARK);
    r(2, 2, 20, 26, open ? '#bfe6ff' : STEEL);
    if (open) r(2, 18, 20, 10, '#8fcf8a');
    for (let k = 0; k < (open ? 1 : 6); k++) { r(2, 2 + k * 4, 20, 3, STEEL_LIGHT); r(2, 5 + k * 4, 20, 1, '#6e7788'); }
    r(10, -3, 4, 2, open ? '#3ddc84' : '#d9534f');
  }

  /** 期日が近い Claude は汗を飛ばす。過ぎた Claude は、汗に加えて両耳から湯気を噴く */
  private drawHaste(a: Agent, now: number): void {
    const due = a.job?.due;
    if (!due || a.leaving || a.held || a.greeting) return;
    const x = Math.round(a.x);
    const top = Math.round(a.y) - a.height;
    const late = due === 'late';
    const every = late ? 520 : 900;
    for (const [k, side] of [-1, 1].entries()) {
      const p = ((now + a.seat * 130 + k * (every / 2)) % every) / every;
      const out = 7 + Math.round(p * 6);
      const rise = Math.round(Math.sin(p * Math.PI) * 5 - p * 5);
      fillRect(this.g, x + side * out - 1, top + 2 - rise, 2, 3, '#8fd8ff', 1 - p * 0.5);
      fillRect(this.g, x + side * out, top + 1 - rise, 1, 1, '#d8f2ff', 1 - p * 0.5);
      if (!late) continue;
      const q = ((now + k * 180) % 700) / 700;
      const size = 2 + Math.round(q * 3);
      fillRect(this.g, x + side * (8 + Math.round(q * 7)) - Math.floor(size / 2), top + 4 - Math.round(q * 6), size, size, '#ffffff', 0.85 * (1 - q));
    }
  }

  /** 完了のごほうび。お金の袋が隣に落ちてきて弾み、金貨が跳ねる。t は受け取り始めてからのミリ秒 */
  private drawPay(a: Agent, t: number): void {
    const x = Math.round(a.x) - 15;
    const y = Math.round(a.y);
    const r: Rect = (dx, dy, w, h, col, al = 1) => fillRect(this.g, x + dx, y + dy, w, h, col, al);
    const fall = Math.min(1, t / 350);
    const bounce = t > 350 && t < 650 ? Math.round(Math.sin(((t - 350) / 300) * Math.PI) * 4) : 0;
    const up = Math.round((1 - fall * fall) * 26) + bounce;
    r(-4, -10 - up, 8, 2, '#8a5a24'); r(-2, -8 - up, 4, 1, '#ffd84d');
    r(-5, -7 - up, 10, 7, '#c58a3d'); r(-6, -5 - up, 12, 4, '#c58a3d');
    r(-2, -6 - up, 1, 1, '#ffe98a'); r(1, -6 - up, 1, 1, '#ffe98a'); r(-1, -5 - up, 2, 4, '#ffe98a'); r(-2, -4 - up, 4, 1, '#ffe98a');
    // 金貨は、袋が着くたびに放物線で飛び出す
    for (let k = 0; k < 6; k++) {
      const age = t - 350 - k * 170;
      if (age < 0 || age > 620) continue;
      const p = age / 620;
      const cx = Math.round((k % 2 ? 1 : -1) * (4 + k * 2) * p);
      const cy = -8 - Math.round(Math.sin(p * Math.PI) * (14 + (k % 3) * 4)) + Math.round(p * 6);
      r(cx - 1, cy, 4, 4, '#b8860b'); r(cx, cy, 2, 4, '#ffd84d'); r(cx, cy + 1, 1, 2, '#fff3b0');
    }
  }

  /** Claude が使っている道具。持ち場に着いているあいだだけ出す（TODO の台車は、いつも押している） */
  private drawTool(a: Agent, now: number): void {
    const { job } = a;
    if (!job || a.leaving) return;
    const x = Math.round(a.x);
    const y = Math.round(a.y);
    if (job.kind === 'lounge') {
      this.drawPodium(a, job, now);
      return;
    }
    if (a.mini) {
      // 小さい Claude の道具：抱えた箱・小さなプレス機・小さな検査台
      const [dir, tx] = job.kind === 'todo' ? [a.facesLeft ? -1 : 1, x] : [1, job.x];
      const r: Rect = (dx, dy, w, h, col, al = 1) => fillRect(this.g, dir > 0 ? tx + dx : tx - dx - w, (job.kind === 'todo' ? y : job.y) + dy, w, h, col, al);
      if (job.kind === 'todo') {
        r(4, -5, 6, 5, BOX); r(6, -5, 2, 5, BOX_TAPE);
      } else if (job.kind === 'doing') {
        const on = stamp(now, a.seat, a.rushing).down && a.working;
        r(6, 0, 9, 2, DARK); r(6, -11, 1, 11, STEEL); r(14, -11, 1, 11, STEEL); r(6, -12, 9, 2, STEEL_LIGHT);
        r(8, on ? -5 : -9, 5, 3, '#d9763c'); r(9, -2, 3, 2, on ? '#ffd84d' : '#c3cad6');
      } else {
        r(-1, -2, 7, 2, STEEL_LIGHT); r(0, 0, 5, 1, DARK); r(0, -6, 5, 4, '#4fbf8f'); r(1, -5, 2, 1, '#dff1ff');
      }
      return;
    }
    if (job.kind === 'todo') {
      if (a.pose !== 'still') return;
      const dir = a.facesLeft ? -1 : 1;
      const r: Rect = (dx, dy, w, h, col, al = 1) => fillRect(this.g, x + (dir > 0 ? 8 + dx : -8 - dx - w), y + dy, w, h, col, al);
      r(0, -8, 1, 7, STEEL_LIGHT); r(0, -2, 13, 2, STEEL); r(2, 0, 2, 2, DARK); r(9, 0, 2, 2, DARK);
      r(3, -9, 9, 7, BOX); r(7, -9, 2, 7, BOX_TAPE);
      return;
    }
    const r: Rect = (dx, dy, w, h, col, al = 1) => fillRect(this.g, job.x + dx, job.y + dy, w, h, col, al);
    if (job.kind === 'doing') {
      // プレス機。跳ねて着地すると下りて、火花が出る
      const { down } = stamp(now, a.seat, a.rushing);
      const on = down && a.working;
      r(9, 0, 14, 3, DARK); r(9, -19, 2, 19, STEEL); r(21, -19, 2, 19, STEEL); r(8, -21, 16, 3, STEEL_LIGHT);
      r(15, -18, 2, on ? 9 : 4, DARK); r(12, on ? -9 : -14, 8, 4, '#d9763c'); r(13, -4, 6, 4, on ? '#ffd84d' : '#c3cad6');
      if (on) { r(10, -7, 1, 1, '#fff3b0'); r(23, -8, 1, 1, '#ffb347'); r(24, -4, 1, 1, '#fff3b0'); r(8, -3, 1, 1, '#ffb347'); }
      return;
    }
    // 検査台。製品に光を当てる
    r(-5, -3, 10, 3, STEEL_LIGHT); r(-4, 0, 8, 2, DARK); PRODUCTS.review((dx, dy, w, h, col) => r(dx, dy, w, h, col), -4, -10);
    const scan = Math.floor(now / (a.rushing ? 90 : 200)) % 14;
    r(-6 + Math.min(scan, 13 - scan) * 2, -12, 1, 10, '#7dffb0', 0.8);
  }
}

/** 流れてくる荷物：部品 → 組み立て中 → 製品 */
const PRODUCTS: Record<JobKind, (r: Rect, x: number, y: number) => void> = {
  todo: (r, x, y) => { r(x, y, 9, 7, BOX); r(x + 4, y, 2, 7, BOX_TAPE); },
  doing: (r, x, y) => { r(x, y + 2, 9, 5, '#d9763c'); r(x + 2, y, 3, 2, STEEL_LIGHT); },
  review: (r, x, y) => { r(x, y + 1, 9, 6, '#4fbf8f'); r(x + 1, y + 2, 4, 2, '#dff1ff'); r(x + 3, y - 1, 3, 2, '#f2b84b'); },
};

/** 奥の壁の設備（左上に看板が重なるので、上の 13 ドットは空ける） */
const MACHINES: Record<JobKind, (r: Rect, w: number, now: number, busy: boolean) => void> = {
  // 部品の棚
  todo: (r, w) => {
    r(10, 14, w - 20, 21, '#4a3220');
    for (let k = 0; k < 2; k++) {
      const y = 15 + k * 10;
      r(12, y, w - 24, 8, '#2f2015');
      for (let x = 14, n = k; x + 9 < w - 12; x += 12, n++) {
        const col = ['#c79a63', '#4aa3df', '#d9534f', '#c79a63', '#4fbf8f'][n % 5];
        r(x, y + 1, 9, 7, col); r(x + 3, y + 3, 3, 2, '#f4f6fa');
      }
      r(10, y + 8, w - 20, 2, '#8b5a2b');
    }
  },
  // 動く歯車・圧力計・煙の出る配管
  doing: (wall, w, now, busy) => {
    wall(0, 17, w, 4, STEEL); wall(0, 17, w, 1, STEEL_LIGHT); for (let x = 12; x < w; x += 30) wall(x, 15, 4, 8, '#6e7788');
    const left = Math.round((w - 104) / 2);
    const r: Rect = (x, y, dw, dh, col, a) => wall(left + x, y, dw, dh, col, a);
    const turn = Math.floor(now / (busy ? 110 : 420)) % 2;
    for (const [cx, k] of [[24, 0], [38, 1]] as const) {
      const y = 25;
      r(cx - 5, y - 5, 10, 10, '#d9a441'); r(cx - 2, y - 2, 4, 4, DARK);
      if ((turn + k) % 2) { r(cx - 1, y - 7, 2, 14, '#d9a441'); r(cx - 7, y - 1, 14, 2, '#d9a441'); r(cx - 2, y - 2, 4, 4, DARK); }
      else for (const [dx, dy] of [[-6, -6], [4, -6], [-6, 4], [4, 4]]) r(cx + dx, y + dy, 2, 2, '#d9a441');
    }
    r(54, 23, 11, 11, STEEL_LIGHT); r(55, 24, 9, 9, '#ffffff'); r(59, 25 + (busy ? Math.floor(now / 160) % 3 : 0), 1, 4, '#d9534f');
    for (const x of [74, 82]) r(x, 21, 5, 14, '#6e7788');
    const puff = Math.floor(now / 260) % 6;
    if (busy) { r(75, 18 - puff * 2, 4, 3, '#ffffff', 0.5 - puff * 0.07); r(83, 16 - ((puff + 3) % 6) * 2, 4, 3, '#ffffff', 0.4); }
  },
  // 検査の画面（右は出荷口）
  review: (r, w, now, busy) => {
    r(10, 14, w - 48, 19, DARK); r(12, 16, w - 52, 15, '#12331f');
    const done = busy ? Math.floor(now / 500) % 4 : 3;
    for (let k = 0; k < 3; k++) {
      const y = 17 + k * 5;
      r(19, y + 1, Math.min(22, w - 62), 1, '#3f9a5c');
      if (k < done) { r(14, y + 1, 1, 1, '#7dff9b'); r(15, y + 2, 1, 1, '#7dff9b'); r(16, y, 1, 2, '#7dff9b'); }
    }
  },
};
