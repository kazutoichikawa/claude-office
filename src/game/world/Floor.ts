import { EXIT_ID, hallFloor, LOBBY_ID, M, officeExit, type WorldLayout } from '@/game/world/officeLayout';
import { FACTORY_ID } from '@/game/world/factoryLayout';
import { FactoryFloor, type FamilyLink } from '@/game/world/FactoryFloor';
import { DepartmentRoom } from '@/game/world/DepartmentRoom';
import { fillRect, glow, type G } from '@/game/world/paint';
import type { Agent } from '@/game/objects/Agent';

export type { FamilyLink };

/** 出口のタイルの文字（3×5ドット） */
const EXIT_LETTERS = [
  ['###', '#..', '##.', '#..', '###'],
  ['#.#', '#.#', '.#.', '#.#', '#.#'],
  ['###', '.#.', '.#.', '.#.', '###'],
  ['###', '.#.', '.#.', '.#.', '.#.'],
];

/**
 * オフィスのフロア全体。外壁と廊下の床を描き、その上に部署の部屋（DepartmentRoom）を並べる。
 * 毎フレーム Graphics に描き直す。
 */
export class Floor {
  private rooms: DepartmentRoom[] = [];
  /** タスクの工場（部署の部屋の代わり） */
  private factory: FactoryFloor | null = null;
  /** ドラッグ中の Claude を落とす先（光らせる）。部署の ID か通路か出口、工場ならタスクのステータス */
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
    const exit = officeExit(this.world);
    const near = (a: Agent) => a.leaving && a.x > exit.x - 16 && a.y > exit.y;
    this.drawExit(this.dropZone === EXIT_ID || [LOBBY_ID, ...this.rooms.map((r) => r.zoneId)].some((id) => agentsOf(id).some(near)));
    for (const room of this.rooms) room.draw(agentsOf(room.zoneId), now);
    // 使用中の家具の枠と点線は、隣の部屋より上に重ねる
    for (const room of this.rooms) room.drawHighlights(agentsOf(room.zoneId), now);
    this.drawDropZone();
  }

  private drawDropZone(): void {
    if (this.dropZone === LOBBY_ID) for (const h of this.world.halls) glow(this.g, hallFloor(h)); // 部署から外す
    if (this.dropZone === EXIT_ID) glow(this.g, officeExit(this.world), '#ff5a5a'); // 削除する
    const z = this.dropZone && this.world.zones.find((x) => x.dept.id === this.dropZone);
    if (!z) return;
    glow(this.g, { x: z.ox, y: z.oy, width: z.width, height: z.height });
  }

  /** 右下の出口。右の外壁に付いた扉（横から見た形）と、その前の床の「EXIT」のタイル。Claude を近づけると扉が開く */
  private drawExit(open: boolean): void {
    const b = officeExit(this.world);
    const R = (x: number, y: number, w: number, h: number, col: string) => fillRect(this.g, b.x + x, b.y + y, w, h, col);
    // 床のタイル
    R(0, 9, 33, 14, '#1f7a4a'); R(1, 10, 31, 12, '#2fae66');
    for (const [n, rows] of EXIT_LETTERS.entries())
      for (const [y, row] of rows.entries()) for (const [x, dot] of [...row].entries()) if (dot === '#') R(2 + n * 8 + x * 2, 11 + y * 2, 2, 2, '#ffffff');
    // 壁の扉（wall は外壁の左端）
    const wall = b.width - M;
    R(wall - 1, 1, 8, 28, '#141824');
    if (open) {
      R(wall, 3, 6, 24, '#bfe6ff'); R(wall, 21, 6, 6, '#8fcf8a'); // 外の明かり
      R(wall - 12, 3, 12, 5, '#141824'); R(wall - 11, 4, 11, 3, '#b98550'); // 手前に開いた扉
    } else {
      R(wall, 3, 5, 24, '#9a6a3c'); R(wall, 3, 1, 24, '#c9955e');
      R(wall + 2, 5, 2, 9, '#7c5230'); R(wall + 2, 17, 2, 8, '#7c5230');
      R(wall - 2, 24, 2, 3, '#ffe14a'); // 取っ手（タイルの文字にかからない高さ）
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
