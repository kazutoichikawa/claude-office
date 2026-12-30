import { K } from '@/game/world/sprites';
import { furnitureRect, type ZoneLayout } from '@/game/world/officeLayout';
import { drawDecor } from '@/game/world/furniture';
import { fillRect, hex, type G } from '@/game/world/paint';
import { roomDecor, type RoomDecor } from '@/domain/roomDecor';
import type { Agent } from '@/game/objects/Agent';

const BOOKS = ['#d9534f', '#4aa3df', '#f2b84b', '#4fbf8f', '#b06fd8', '#e8ecf5'];
const CHECK: [number, number][] = [[0, 1], [1, 2], [2, 1], [3, 0]];

/**
 * フロアの上の部署の部屋1つ。カーペット・壁・窓・時計・本棚・ホワイトボード・キャビネット・
 * 観葉植物と、部署ごとに違う飾りの家具を描き、使用中の家具をハイライトする。
 */
export class DepartmentRoom {
  private readonly decor: RoomDecor;

  constructor(private readonly g: G, readonly zone: ZoneLayout) {
    this.decor = roomDecor(zone.dept.id, zone.width, zone.height);
  }

  get zoneId(): string {
    return this.zone.dept.id;
  }

  private readonly R = (x: number, y: number, w: number, h: number, col: string, a = 1): void =>
    fillRect(this.g, x, y, w, h, col, a);

  /** 部屋（床・壁・家具）を描く。Claude 本体は別のスプライト */
  draw(agents: Agent[], now: number): void {
    const z = this.zone;
    const { ox, oy, width: w, height: h } = z;
    /** 入口（手前の壁の中央）の左端と右端 */
    const doorL = w / 2 - 12;
    const doorR = w / 2 + 12;
    const at = furnitureRect(w);
    const color = z.dept.color;
    const r = (x: number, y: number, w: number, h: number, k: string, a = 1) => this.R(ox + x, oy + y, w, h, k, a);
    const any = (act: string) => agents.some((a) => a.fx.act === act);

    // カーペット
    const floorBottom = h - 4;
    for (let y = 32; y < floorBottom; y += 16)
      for (let x = 4; x < w - 4; x += 16)
        r(x, y, Math.min(16, w - 4 - x), Math.min(16, floorBottom - y), (((x - 4) >> 4) + ((y - 32) >> 4)) & 1 ? '#4e5a7e' : '#4a5578');
    // 奥の壁
    r(0, 0, w, 32, '#56628f'); r(0, 0, w, 3, '#3a4268'); r(0, 22, w, 10, '#4d5984'); r(0, 30, w, 2, color);
    // 側面と手前の壁（入口は中央）
    r(0, 0, 4, h, '#2c3352'); r(w - 4, 0, 4, h, '#2c3352');
    r(0, h - 4, doorL, 4, '#2c3352'); r(doorR, h - 4, w - doorR, 4, '#2c3352');
    r(doorL - 2, h - 4, 2, 4, color); r(doorR, h - 4, 2, 4, color);
    r(0, h, doorL, 2, '#000000', 0.18); r(doorR, h, w - doorR, 2, '#000000', 0.18);
    // 入口マット
    r(doorL, h - 14, 24, 10, color, 0.6);
    // 窓と時計は、本棚とホワイトボードのあいだに入るだけ（1カラムの部屋には無い）
    for (let x = 54; x + 32 <= at.board[0]; x += x === 54 ? 52 : 34) this.drawWindow(ox + x, oy + 14, now);
    if (at.board[0] >= 100) this.drawClock(ox + 86, oy + 16, now);
    // 本棚
    const sx = at.shelf[0] + 2;
    const sy = at.shelf[1] + 2;
    r(sx, sy, 36, 18, '#6b4423');
    for (let k = 0; k < 2; k++) {
      const y = sy + 2 + k * 8;
      r(sx + 2, y, 32, 7, '#3a2410');
      for (let b = 0; b < 7; b++) {
        const hh = 4 + ((b * 5 + k * 3) % 3);
        let by = y + 7 - hh;
        if (any('read') && k === 1 && b === 3) by += 2;
        r(sx + 3 + Math.round(b * 4.4), by, 3, hh, BOOKS[(b + k * 2) % 6]);
      }
      r(sx + 2, y + 7, 32, 1, '#8b5a2b');
    }
    // ホワイトボード
    const bx = at.board[0] + 2;
    r(bx, 13, 42, 19, '#9aa3b8'); r(bx + 2, 15, 38, 15, '#f4f6fa'); r(bx + 6, 32, 30, 1, '#7d869b');
    const t = this.boardTicks(agents, now);
    for (let k = 0; k < 3; k++) {
      const y = 16 + k * 5;
      r(bx + 3, y, 4, 4, '#d4d9e6'); r(bx + 9, y + 1, 26, 1, '#c0c7d8');
      if (k < t) for (const [px, py] of CHECK) r(bx + 3 + px, y + py, 1, 1, '#2f9e6e');
    }
    // キャビネット
    const cx = at.cab[0] + 2;
    r(cx, 14, 20, 24, '#6e7788');
    for (let k = 0; k < 3; k++) {
      const y = 16 + k * 7;
      if (any('file') && k === 1) {
        r(cx + 2, y, 16, 6, '#2b3040'); r(cx + 2, y + 3, 16, 6, '#c3cad6'); r(cx + 4, y + 1, 12, 2, '#ffffff'); r(cx + 8, y + 6, 4, 1, '#4a5568');
      } else {
        r(cx + 2, y, 16, 6, '#aab3c2'); r(cx + 8, y + 2, 4, 1, '#4a5568');
      }
    }
    // 観葉植物
    this.plant(ox + 6, oy + h - 24);
    this.plant(ox + w - 18, oy + h - 24);
    // 飾りの家具とラグ
    drawDecor(r, this.decor, now);
  }

  private drawWindow(x: number, y: number, now: number): void {
    const R = this.R;
    R(x, y, 26, 14, '#e8e0cc'); R(x + 2, y + 2, 22, 10, '#9fd6ff');
    const cloud = x + 2 + Math.floor((now / 700) % 14);
    R(cloud, y + 5, 6, 2, '#ffffff'); R(cloud + 1, y + 4, 3, 1, '#ffffff');
    R(x + 12, y + 2, 2, 10, '#e8e0cc'); R(x + 2, y + 10, 22, 1, '#cfc6ae');
  }

  private drawClock(x: number, y: number, now: number): void {
    this.R(x, y, 12, 12, K); this.R(x + 1, y + 1, 10, 10, '#ffffff');
    const ang = now / 4000 + this.zone.index;
    this.g.lineStyle(1, hex(K), 1);
    this.g.lineBetween(x + 6.5, y + 6.5, x + 6.5 + Math.sin(ang) * 4, y + 6.5 - Math.cos(ang) * 4);
  }

  private boardTicks(agents: Agent[], now: number): number {
    let t = 0;
    for (const { fx } of agents) {
      t = Math.max(t, fx.highlight === 'board' ? Math.min(3, Math.floor((3.99 * (now - fx.boardT0)) / fx.boardDur)) : fx.boardTicks);
    }
    return t;
  }

  private plant(x: number, y: number): void {
    const R = this.R;
    R(x + 1, y + 10, 10, 8, '#b3563a'); R(x + 4, y + 2, 4, 9, '#3fa86b'); R(x, y + 5, 5, 3, '#3fa86b');
    R(x + 7, y + 4, 5, 3, '#4fbf8f'); R(x + 3, y, 6, 3, '#4fbf8f');
  }

  /** 使用中の家具を黄色枠で点滅させ、Claude から点線で指し示す */
  drawHighlights(agents: Agent[], now: number): void {
    for (const a of agents) this.drawHighlight(a, now);
  }

  private drawHighlight(a: Agent, now: number): void {
    const z = this.zone;
    const key = a.fx.highlight;
    if (!key) return;
    const [qx, qy, qw, qh] = furnitureRect(z.width)[key];
    const x = z.ox + qx, y = z.oy + qy;
    const alpha = 0.55 + 0.45 * Math.sin(now / 180);
    const c = '#ffe14a';
    this.R(x - 2, y - 2, qw + 4, 1, c, alpha);
    this.R(x - 2, y + qh + 1, qw + 4, 1, c, alpha);
    this.R(x - 2, y - 1, 1, qh + 2, c, alpha);
    this.R(x + qw + 1, y - 1, 1, qh + 2, c, alpha);
    this.dashed(a.x, a.y - 11, x + qw / 2, y + qh + 2, hex(c), alpha);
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
