import Phaser from 'phaser';
import { Agent } from '../objects/Agent';
import { RoomRenderer } from '../world/RoomRenderer';
import { MAX_SEATS, SEAT_OFFSET_X, SEAT_Y, SEATS, type WorldLayout, type ZoneLayout } from '../world/officeLayout';
import { botPalette, botRows, botTexKey, FACINGS, paintRows, SPRITE_W, type Outfit } from '../world/sprites';
import type { SessionKind } from '../../domain/sessionState';
import { bus } from '../../core/EventBus';

export interface OfficeSceneData {
  world: WorldLayout;
  onReady?: (scene: OfficeScene) => void;
}

export interface SeatRequest {
  id: string;
  name: string;
  /** 体の色（#rrggbb） */
  color: string;
  zoneId: string;
  sessionId?: string;
}

/**
 * オフィス全体（複数部署の部屋）を表示するシーン。
 * Claude は addAgent で空いている席に追加、removeAgent で退席させる。
 */
export class OfficeScene extends Phaser.Scene {
  static readonly KEY = 'office';

  world!: WorldLayout;
  readonly agents = new Map<string, Agent>();

  private room!: RoomRenderer;
  private onReady?: (scene: OfficeScene) => void;
  private frameListeners = new Set<(scene: OfficeScene) => void>();

  constructor() {
    super(OfficeScene.KEY);
  }

  init(data: OfficeSceneData): void {
    this.world = data.world;
    this.onReady = data.onReady;
  }

  create(): void {
    this.room = new RoomRenderer(this.add.graphics().setDepth(0), this.world);
    // オフィス全体を動ける範囲にして、表示枠（カメラ）だけを動かす
    this.cameras.main.setBounds(0, 0, this.world.width, this.world.height);
    this.onReady?.(this);
  }

  update(): void {
    const now = performance.now();
    this.room.draw((id) => this.agentsIn(id), now);
    this.agents.forEach((a) => a.update(now));
    this.frameListeners.forEach((fn) => fn(this));
  }

  /**
   * 部署の追加・削除のあと、オフィスをその場で組み直す（ページの読み込み直しはしない）。
   * 残る部署の Claude は同じ席のまま新しい部屋の位置へ移し、無くなった部署の Claude は退席させる。
   */
  setWorld(world: WorldLayout): void {
    this.world = world;
    this.room.setWorld(world);
    for (const a of [...this.agents.values()]) {
      const z = this.zone(a.zoneId);
      if (!z) {
        this.removeAgent(a.id);
        continue;
      }
      const st = SEATS[a.seat];
      a.x = z.ox + st.x + SEAT_OFFSET_X;
      a.y = z.oy + SEAT_Y + st.dy;
    }
    const { width, height } = world.view;
    this.scale.setGameSize(width, height);
    this.scale.refresh(); // 表示枠（#stage）の縦横比が変わったので、キャンバスを枠に合わせ直す
    this.cameras.main.setSize(width, height);
    this.cameras.main.setBounds(0, 0, world.width, world.height);
    this.scrollBy(0, 0); // 表示枠をオフィスの内側に収め直す
  }

  /** 毎フレーム呼ばれる（DOM オーバーレイの位置同期などに使う） */
  onFrame(fn: (scene: OfficeScene) => void): () => void {
    this.frameListeners.add(fn);
    return () => this.frameListeners.delete(fn);
  }

  /** 表示枠の左上（オフィス全体の中での位置） */
  get scrollPos(): { x: number; y: number } {
    const cam = this.cameras.main;
    return { x: cam.scrollX, y: cam.scrollY };
  }

  /** 表示枠を動かす（オフィスの外には出ない）。実際に動いた量を返す */
  scrollBy(dx: number, dy: number): { dx: number; dy: number } {
    const cam = this.cameras.main;
    const before = { x: cam.scrollX, y: cam.scrollY };
    const maxX = Math.max(0, this.world.width - this.world.view.width);
    const maxY = Math.max(0, this.world.height - this.world.view.height);
    cam.setScroll(Phaser.Math.Clamp(cam.scrollX + dx, 0, maxX), Phaser.Math.Clamp(cam.scrollY + dy, 0, maxY));
    return { dx: cam.scrollX - before.x, dy: cam.scrollY - before.y };
  }

  /** 部署の部屋が表示枠に入るように動かす */
  scrollToZone(zoneId: string): void {
    const z = this.zone(zoneId);
    if (!z) return;
    const cam = this.cameras.main;
    this.scrollBy(z.ox - 8 - cam.scrollX, z.oy - 8 - cam.scrollY);
  }

  zone(zoneId: string): ZoneLayout | undefined {
    return this.world.zones.find((z) => z.dept.id === zoneId);
  }

  agentsIn(zoneId: string): Agent[] {
    return [...this.agents.values()].filter((a) => a.zoneId === zoneId);
  }

  /** 部署の空いている席に Claude を座らせる。満席なら null */
  addAgent(req: SeatRequest): Agent | null {
    const z = this.zone(req.zoneId);
    if (!z) return null;
    const taken = new Set(this.agentsIn(req.zoneId).map((a) => a.seat));
    const seat = [...Array(MAX_SEATS).keys()].find((s) => !taken.has(s));
    if (seat === undefined) return null;
    this.removeAgent(req.id);
    const st = SEATS[seat];
    this.ensureBotTextures(req.color);
    const agent = new Agent(this, { ...req, seat, x: z.ox + st.x + SEAT_OFFSET_X, y: z.oy + SEAT_Y + st.dy });
    agent.onClick((a) => bus.emit('agent:click', { agentId: a.id, sessionId: a.sessionId }));
    this.agents.set(agent.id, agent);
    bus.emit('agent:added', { agentId: agent.id, zoneId: agent.zoneId });
    return agent;
  }

  /** Claude の色・服装のドット絵テクスチャを（まだ無ければ）作る */
  private ensureBotTextures(color: string, outfit: Outfit = 'plain'): void {
    for (const f of FACINGS) {
      const key = botTexKey(f, color, outfit);
      if (this.textures.exists(key)) continue;
      const rows = botRows(f, outfit);
      const tex = this.textures.createCanvas(key, SPRITE_W, rows.length);
      if (!tex) continue;
      paintRows(tex.getContext(), rows, 0, 0, botPalette(color));
      tex.refresh();
    }
  }

  /** セッションの種類に合わせて見た目を変える：Claude Code=サングラス＋ヘッドホン、チャット=ノートパソコン、Cowork=作業着 */
  setAgentKind(agent: Agent, kind: SessionKind): void {
    const outfit: Outfit = kind === 'code' ? 'code' : kind === 'cowork' ? 'work' : 'plain';
    this.ensureBotTextures(agent.color, outfit);
    agent.setLook(outfit, kind === 'chat' ? 'laptop' : 'desktop');
  }

  removeAgent(id: string): void {
    const a = this.agents.get(id);
    if (!a) return;
    a.destroy();
    this.agents.delete(id);
    bus.emit('agent:removed', { agentId: id, zoneId: a.zoneId });
  }
}
