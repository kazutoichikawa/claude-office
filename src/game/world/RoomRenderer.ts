import type Phaser from 'phaser';
import { K } from './sprites';
import { furnitureRect, M, RH, RW, SEATS, type WorldLayout, type ZoneLayout } from './officeLayout';
import type { Agent } from '../objects/Agent';

type G = Phaser.GameObjects.Graphics;

const colorCache = new Map<string, number>();
const hex = (s: string): number => {
  let v = colorCache.get(s);
  if (v === undefined) colorCache.set(s, (v = parseInt(s.slice(1), 16)));
  return v;
};

const BOOKS = ['#d9534f', '#4aa3df', '#f2b84b', '#4fbf8f', '#b06fd8', '#e8ecf5'];
const CHECK: [number, number][] = [[0, 1], [1, 2], [2, 1], [3, 0]];

/**
 * オフィス全体（廊下 + 各部署の部屋）を毎フレーム Graphics に描く。
 * 元HTMLの drawWorld / drawZone / drawHighlight の移植。
 */
export class RoomRenderer {
  constructor(private readonly g: G, private world: WorldLayout) {}

  /** 部署の増減でオフィスの形が変わったときに差し替える */
  setWorld(world: WorldLayout): void {
    this.world = world;
  }

  private R(x: number, y: number, w: number, h: number, col: string, a = 1): void {
    this.g.fillStyle(hex(col), a);
    this.g.fillRect(Math.round(x), Math.round(y), w, h);
  }

  draw(agentsOf: (zoneId: string) => Agent[], now: number): void {
    const { width: CW, height: CH } = this.world;
    const tick = Math.floor(now / 200);
    this.g.clear();
    this.R(0, 0, CW, CH, '#2a2f52');
    for (let ty = 0; ty < Math.ceil((CH - 2 * M) / 16); ty++)
      for (let tx = 0; tx < Math.ceil((CW - 2 * M) / 16); tx++)
        this.R(M + tx * 16, M + ty * 16, 16, 16, (tx + ty) & 1 ? '#848db0' : '#8a93b5');
    this.R(0, 0, CW, M, '#2a2f52'); this.R(0, CH - M, CW, M, '#2a2f52');
    this.R(0, 0, M, CH, '#2a2f52'); this.R(CW - M, 0, M, CH, '#2a2f52');

    for (const z of this.world.zones) this.drawZone(z, agentsOf(z.dept.id), now, tick);
    for (const z of this.world.zones) for (const a of agentsOf(z.dept.id)) this.drawHighlight(z, a, now);
  }

  private drawZone(z: ZoneLayout, agents: Agent[], now: number, tick: number): void {
    const { ox, oy } = z;
    const color = z.dept.color;
    const r = (x: number, y: number, w: number, h: number, k: string, a = 1) => this.R(ox + x, oy + y, w, h, k, a);
    const any = (act: string) => agents.some((a) => a.fx.act === act);

    // カーペット
    const floorBottom = RH - 4;
    for (let y = 32; y < floorBottom; y += 16)
      for (let x = 4; x < 180; x += 16)
        r(x, y, Math.min(16, 180 - x), Math.min(16, floorBottom - y), (((x - 4) >> 4) + ((y - 32) >> 4)) & 1 ? '#4e5a7e' : '#4a5578');
    // 奥の壁
    r(0, 0, RW, 32, '#56628f'); r(0, 0, RW, 3, '#3a4268'); r(0, 22, RW, 10, '#4d5984'); r(0, 30, RW, 2, color);
    // 側面と手前の壁（入口は中央）
    r(0, 0, 4, RH, '#2c3352'); r(RW - 4, 0, 4, RH, '#2c3352');
    r(0, RH - 4, 80, 4, '#2c3352'); r(104, RH - 4, RW - 104, 4, '#2c3352');
    r(78, RH - 4, 2, 4, color); r(104, RH - 4, 2, 4, color);
    r(0, RH, 80, 2, '#000000', 0.18); r(104, RH, RW - 104, 2, '#000000', 0.18);
    // 入口マット
    r(80, RH - 14, 24, 10, color, 0.6);
    // 窓
    r(54, 14, 26, 14, '#e8e0cc'); r(56, 16, 22, 10, '#9fd6ff');
    const cx = 56 + Math.floor((now / 700) % 14);
    r(cx, 19, 6, 2, '#ffffff'); r(cx + 1, 18, 3, 1, '#ffffff');
    r(66, 16, 2, 10, '#e8e0cc'); r(56, 24, 22, 1, '#cfc6ae');
    // 時計
    r(86, 16, 12, 12, K); r(87, 17, 10, 10, '#ffffff');
    const ang = now / 4000 + z.index;
    this.g.lineStyle(1, hex(K), 1);
    this.g.lineBetween(ox + 92.5, oy + 22.5, ox + 92.5 + Math.sin(ang) * 4, oy + 22.5 - Math.cos(ang) * 4);
    // 本棚
    r(10, 14, 36, 18, '#6b4423');
    for (let k = 0; k < 2; k++) {
      const y = 16 + k * 8;
      r(12, y, 32, 7, '#3a2410');
      for (let b = 0; b < 7; b++) {
        const hh = 4 + ((b * 5 + k * 3) % 3);
        let by = y + 7 - hh;
        if (any('read') && k === 1 && b === 3) by += 2;
        r(13 + Math.round(b * 4.4), by, 3, hh, BOOKS[(b + k * 2) % 6]);
      }
      r(12, y + 7, 32, 1, '#8b5a2b');
    }
    // ホワイトボード
    r(106, 13, 42, 19, '#9aa3b8'); r(108, 15, 38, 15, '#f4f6fa'); r(112, 32, 30, 1, '#7d869b');
    const t = this.boardTicks(agents, now);
    for (let k = 0; k < 3; k++) {
      const y = 16 + k * 5;
      r(109, y, 4, 4, '#d4d9e6'); r(115, y + 1, 26, 1, '#c0c7d8');
      if (k < t) CHECK.forEach(([px, py]) => r(109 + px, y + py, 1, 1, '#2f9e6e'));
    }
    // キャビネット
    r(156, 14, 20, 24, '#6e7788');
    for (let k = 0; k < 3; k++) {
      const y = 16 + k * 7;
      if (any('file') && k === 1) {
        r(158, y, 16, 6, '#2b3040'); r(158, y + 3, 16, 6, '#c3cad6'); r(160, y + 1, 12, 2, '#ffffff'); r(164, y + 6, 4, 1, '#4a5568');
      } else {
        r(158, y, 16, 6, '#aab3c2'); r(164, y + 2, 4, 1, '#4a5568');
      }
    }
    // 机・モニター・椅子。Claude は机の奥で手前を向いて座る
    // 机はセッション（Claude）がいる席にだけ置く（空席の机は作らない）
    SEATS.forEach(({ x: sx, dy }, s) => {
      const ag = agents.find((a) => a.seat === s);
      if (!ag) return;
      const d = (x: number, y: number, w: number, h: number, k: string) => r(x, y + dy, w, h, k);
      d(sx - 16, 51, 16, 16, '#2c3348'); // 椅子の背もたれ（Claude の後ろ）
      d(sx - 18, 66, 36, 14, '#b88a5a'); d(sx - 18, 78, 36, 2, '#8a6238');
      // 画面に流れるコード（行の位置と最大幅は PC ごと）
      const lines = (x: number, y0: number, rows: number, maxW: number) => {
        if (ag.fx.screen) {
          for (let k = 0; k < rows; k++) {
            const w = 4 + ((k * 5 + tick * 3 + s * 2) % 8);
            const bad = ag.fx.err && tick % 2 === 0;
            d(x, y0 + k * 2, Math.min(w, maxW), 1, ag.fx.err ? (bad ? '#d9534f' : '#7a2e2c') : '#4fbf8f');
          }
        } else d(x, y0 + 1, 5, 1, '#24402f');
      };
      if (ag.device === 'laptop') {
        // ノートパソコン（チャット）：机の右半分に開いた画面と本体。外付けキーボードはなし
        d(sx + 2, 57, 15, 9, '#aab3c2'); // 画面のふち
        d(sx + 3, 58, 13, 7, '#0e1a14');
        lines(sx + 4, 59, 3, 11);
        d(sx + 1, 66, 17, 2, '#c3cad6'); // 本体（キーボード部分）
        d(sx + 3, 66, 13, 1, '#8a93a8');
      } else {
        // デスクトップ PC：モニターは机の右半分、キーボードは左
        d(sx + 2, 54, 15, 12, '#2b3040'); d(sx + 8, 66, 3, 2, '#2b3040');
        d(sx + 3, 55, 13, 9, '#0e1a14');
        lines(sx + 4, 56, 4, 11);
        d(sx - 14, 69, 12, 4, '#d8dce6');
        for (let k = 0; k < 4; k++) d(sx - 13 + k * 3, 70, 2, 1, '#9aa3b8');
      }
      d(sx + 10, 71, 4, 4, '#ffffff'); d(sx + 11, 72, 2, 2, '#6b3d1e');
    });
    this.plant(ox + 6, oy + RH - 24); this.plant(ox + 166, oy + RH - 24);
  }

  private boardTicks(agents: Agent[], now: number): number {
    let t = 0;
    for (const { fx } of agents) {
      t = Math.max(t, fx.highlight === 'board' ? Math.min(3, Math.floor((3.99 * (now - fx.boardT0)) / fx.boardDur)) : fx.boardTicks);
    }
    return t;
  }

  private plant(x: number, y: number): void {
    const R = this.R.bind(this);
    R(x + 1, y + 10, 10, 8, '#b3563a'); R(x + 4, y + 2, 4, 9, '#3fa86b'); R(x, y + 5, 5, 3, '#3fa86b');
    R(x + 7, y + 4, 5, 3, '#4fbf8f'); R(x + 3, y, 6, 3, '#4fbf8f');
  }

  /** 使用中の家具を黄色枠で点滅させ、席から点線で指し示す */
  private drawHighlight(z: ZoneLayout, a: Agent, now: number): void {
    const key = a.fx.highlight;
    if (!key) return;
    const [qx, qy, qw, qh] = furnitureRect(key, a.seat);
    const x = z.ox + qx, y = z.oy + qy;
    const alpha = 0.55 + 0.45 * Math.sin(now / 180);
    const c = '#ffe14a';
    this.R(x - 2, y - 2, qw + 4, 1, c, alpha);
    this.R(x - 2, y + qh + 1, qw + 4, 1, c, alpha);
    this.R(x - 2, y - 1, 1, qh + 2, c, alpha);
    this.R(x + qw + 1, y - 1, 1, qh + 2, c, alpha);
    if (key !== 'desk') this.dashed(a.x, a.y - 11, x + qw / 2, y + qh + 2, hex(c), alpha);
  }

  private dashed(x1: number, y1: number, x2: number, y2: number, color: number, alpha: number): void {
    const len = Math.hypot(x2 - x1, y2 - y1);
    const ux = (x2 - x1) / len, uy = (y2 - y1) / len;
    this.g.lineStyle(1, color, alpha);
    for (let d = 0; d < len; d += 5) {
      const e = Math.min(d + 2, len);
      this.g.lineBetween(x1 + ux * d, y1 + uy * d, x1 + ux * e, y1 + uy * e);
    }
  }
}
