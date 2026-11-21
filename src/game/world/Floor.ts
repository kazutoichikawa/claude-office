import { M, type WorldLayout } from './officeLayout';
import { DepartmentRoom } from './DepartmentRoom';
import { fillRect, type G } from './paint';
import type { Agent } from '../objects/Agent';

/**
 * オフィスのフロア全体。外壁と廊下の床を描き、その上に部署の部屋（DepartmentRoom）を並べる。
 * 毎フレーム Graphics に描き直す。
 */
export class Floor {
  private rooms: DepartmentRoom[] = [];

  constructor(private readonly g: G, private world: WorldLayout) {
    this.setWorld(world);
  }

  /** 部署の増減でオフィスの形が変わったときに、部屋を並べ直す */
  setWorld(world: WorldLayout): void {
    this.world = world;
    this.rooms = world.zones.map((z) => new DepartmentRoom(this.g, z));
  }

  draw(agentsOf: (zoneId: string) => Agent[], now: number): void {
    const tick = Math.floor(now / 200);
    this.g.clear();
    this.drawGround();
    for (const room of this.rooms) room.draw(agentsOf(room.zoneId), now, tick);
    // 使用中の家具の枠と点線は、隣の部屋より上に重ねる
    for (const room of this.rooms) room.drawHighlights(agentsOf(room.zoneId), now);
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
