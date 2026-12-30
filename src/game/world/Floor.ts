import { M, RH, RW, type WorldLayout } from '@/game/world/officeLayout';
import { DepartmentRoom } from '@/game/world/DepartmentRoom';
import { fillRect, hex, type G } from '@/game/world/paint';
import type { Agent } from '@/game/objects/Agent';

/** フローの矢印（Claude から Claude へ）。active=矢印の先が実行中 */
export interface FlowLink {
  from: string;
  to: string;
  active: boolean;
}

/**
 * オフィスのフロア全体。外壁と廊下の床を描き、その上に部署の部屋（DepartmentRoom）を並べ、フローの矢印を重ねる。
 * 毎フレーム Graphics に描き直す。
 */
export class Floor {
  private rooms: DepartmentRoom[] = [];
  /** ドラッグ中の Claude を落とす先の部屋（光らせる） */
  dropZone: string | null = null;

  constructor(private readonly g: G, private world: WorldLayout) {
    this.setWorld(world);
  }

  /** 部署の増減でオフィスの形が変わったときに、部屋を並べ直す */
  setWorld(world: WorldLayout): void {
    this.world = world;
    this.rooms = world.zones.map((z) => new DepartmentRoom(this.g, z));
  }

  draw(agentsOf: (zoneId: string) => Agent[], now: number, links: FlowLink[] = [], agent?: (id: string) => Agent | undefined): void {
    this.g.clear();
    this.drawGround();
    this.drawLobby();
    for (const room of this.rooms) room.draw(agentsOf(room.zoneId), now);
    // 使用中の家具の枠と点線は、隣の部屋より上に重ねる
    for (const room of this.rooms) room.drawHighlights(agentsOf(room.zoneId), now);
    this.drawDropZone();
    if (agent) for (const l of links) this.drawLink(l, agent, now);
  }

  private drawDropZone(): void {
    const z = this.dropZone && this.world.zones.find((x) => x.dept.id === this.dropZone);
    if (!z) return;
    fillRect(this.g, z.ox, z.oy, RW, RH, '#ffe14a', 0.14);
    this.g.lineStyle(2, hex('#ffe14a'), 1);
    this.g.strokeRect(z.ox + 1, z.oy + 1, RW - 2, RH - 2);
  }

  /**
   * フローのつながり：Claude の足元どうしを点線の矢印で結ぶ（実行中は黄色で流れる）。
   * 頭の上は名札と吹き出しが重なるので、足元に描く
   */
  private drawLink(l: FlowLink, agent: (id: string) => Agent | undefined, now: number): void {
    const a = agent(l.from);
    const b = agent(l.to);
    if (!a || !b) return;
    const x1 = a.x, y1 = a.y + 4, x2 = b.x, y2 = b.y + 4;
    const len = Math.hypot(x2 - x1, y2 - y1);
    if (len < 8) return;
    const ux = (x2 - x1) / len, uy = (y2 - y1) / len;
    const color = hex(l.active ? '#ffe14a' : '#b7c0ff');
    const alpha = l.active ? 1 : 0.8;
    const shift = l.active ? (now / 60) % 6 : 0;
    this.g.lineStyle(1, color, alpha);
    // 両端は頭にかからないよう少し空ける
    for (let d = 6 + shift; d < len - 8; d += 6) {
      const e = Math.min(d + 3, len - 8);
      this.g.lineBetween(x1 + ux * d, y1 + uy * d, x1 + ux * e, y1 + uy * e);
    }
    // 矢じり
    const tx = x2 - ux * 7, ty = y2 - uy * 7;
    this.g.fillStyle(color, alpha);
    this.g.fillTriangle(tx, ty, tx - ux * 4 - uy * 3, ty - uy * 4 + ux * 3, tx - ux * 4 + uy * 3, ty - uy * 4 - ux * 3);
  }

  /** 未配属の Claude が歩く広場：じゅうたんと、両端の植木 */
  private drawLobby(): void {
    const { x, y, width: w, height: h } = this.world.lobby;
    const R = (dx: number, dy: number, rw: number, rh: number, col: string, a = 1) => fillRect(this.g, x + dx, y + dy, rw, rh, col, a);
    R(0, 0, w, h, '#4a5284');
    R(0, 0, w, 3, '#3a4170');
    R(4, 22, w - 8, h - 26, '#5d67a3');
    R(6, 24, w - 12, h - 30, '#6f7abb');
    for (let dx = 14; dx < w - 16; dx += 16) R(dx, 24 + Math.floor((h - 30) / 2), 6, 1, '#8c97d6');
    R(0, h, w, 2, '#000000', 0.18);
    for (const dx of [4, w - 14]) {
      R(dx + 2, 12, 6, 6, '#a8623f');
      R(dx + 1, 6, 8, 6, '#3f9a5c');
      R(dx + 3, 3, 4, 4, '#56b877');
    }
  }

  /** 外壁と、部屋のあいだの廊下の床（市松模様） */
  private drawGround(): void {
    const { width: CW, height: CH } = this.world;
    const R = (x: number, y: number, w: number, h: number, col: string) => fillRect(this.g, x, y, w, h, col);
    R(0, 0, CW, CH, '#2a2f52');
    for (let ty = 0; ty < Math.ceil((CH - 2 * M) / 16); ty++)
      for (let tx = 0; tx < Math.ceil((CW - 2 * M) / 16); tx++)
        R(M + tx * 16, M + ty * 16, 16, 16, (tx + ty) & 1 ? '#848db0' : '#8a93b5');
    R(0, 0, CW, M, '#2a2f52'); R(0, CH - M, CW, M, '#2a2f52');
    R(0, 0, M, CH, '#2a2f52'); R(CW - M, 0, M, CH, '#2a2f52');
  }
}
