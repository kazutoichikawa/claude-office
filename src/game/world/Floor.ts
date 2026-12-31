import { hallFloor, LOBBY_ID, M, type WorldLayout } from '@/game/world/officeLayout';
import { FACTORY_ID } from '@/game/world/factoryLayout';
import { FactoryFloor, type FamilyLink } from '@/game/world/FactoryFloor';
import { DepartmentRoom } from '@/game/world/DepartmentRoom';
import { fillRect, glow, type G } from '@/game/world/paint';
import type { Agent } from '@/game/objects/Agent';

export type { FamilyLink };

/**
 * オフィスのフロア全体。外壁と廊下の床を描き、その上に部署の部屋（DepartmentRoom）を並べる。
 * 毎フレーム Graphics に描き直す。
 */
export class Floor {
  private rooms: DepartmentRoom[] = [];
  /** タスクの工場（部署の部屋の代わり） */
  private factory: FactoryFloor | null = null;
  /** ドラッグ中の Claude を落とす先（光らせる）。部署の ID か、工場ならタスクのステータス */
  dropZone: string | null = null;

  constructor(private readonly g: G, private world: WorldLayout) {
    this.setWorld(world);
  }

  /** 部署の増減でオフィスの形が変わったときに、部屋を並べ直す */
  setWorld(world: WorldLayout): void {
    this.world = world;
    this.factory = world.stations ? new FactoryFloor(this.g, world.stations, world) : null;
    this.rooms = world.zones.map((z) => new DepartmentRoom(this.g, z));
  }

  draw(agentsOf: (zoneId: string) => Agent[], now: number, family: FamilyLink[], agent: (id: string) => Agent | undefined): void {
    this.g.clear();
    this.drawGround();
    this.factory?.draw(agentsOf(FACTORY_ID), now, this.dropZone, family, agent);
    if (this.factory) return;
    for (const room of this.rooms) room.draw(agentsOf(room.zoneId), now);
    // 使用中の家具の枠と点線は、隣の部屋より上に重ねる
    for (const room of this.rooms) room.drawHighlights(agentsOf(room.zoneId), now);
    this.drawDropZone();
  }

  private drawDropZone(): void {
    if (this.dropZone === LOBBY_ID) for (const h of this.world.halls) glow(this.g, hallFloor(h)); // 部署から外す
    const z = this.dropZone && this.world.zones.find((x) => x.dept.id === this.dropZone);
    if (!z) return;
    glow(this.g, { x: z.ox, y: z.oy, width: z.width, height: z.height });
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
