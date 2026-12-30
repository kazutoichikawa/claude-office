import Phaser from 'phaser';
import { Agent } from '../objects/Agent';
import { Floor, type FlowLink } from '../world/Floor';
import { MAX_SEATS, SEAT_OFFSET_X, SEAT_Y, SEATS, type WorldLayout, type ZoneLayout } from '../world/officeLayout';
import { botPalette, botRows, botTexKey, paintRows, SPRITE_W, type Outfit } from '../world/sprites';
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

  private floor!: Floor;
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
    this.floor = new Floor(this.add.graphics().setDepth(0), this.world);
    // 表示枠（カメラ）だけを動かす。原点を左上にして scrollX/Y＝表示枠の左上にする（範囲は scrollBy で自前で制限）
    this.cameras.main.setOrigin(0, 0);
    this.onReady?.(this);
  }

  /** フロアに描くフローの矢印 */
  private flowLinks: FlowLink[] = [];

  setFlowLinks(links: FlowLink[]): void {
    this.flowLinks = links;
  }

  update(): void {
    const now = performance.now();
    this.floor.draw((id) => this.agentsIn(id), now, this.flowLinks, (id) => this.agents.get(id));
    for (const a of this.agents.values()) a.update(now);
    for (const fn of this.frameListeners) fn(this);
  }

  /**
   * 部署の追加・削除のあと、オフィスをその場で組み直す（ページの読み込み直しはしない）。
   * 残る部署の Claude は同じ席のまま新しい部屋の位置へ移し、無くなった部署の Claude は退席させる。
   */
  setWorld(world: WorldLayout): void {
    this.world = world;
    this.floor.setWorld(world);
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
    this.fitView();
  }

  /** 表示枠の高さ（ドット）。null なら部署の数で決まるいつもの高さ */
  private viewHeight: number | null = null;

  /** 表示枠の大きさ（ドット）。高さはドラッグで変えられる */
  get view(): { width: number; height: number } {
    return { width: this.world.view.width, height: this.viewHeight ?? this.world.view.height };
  }

  setViewHeight(height: number | null): void {
    if (this.viewHeight === height) return;
    this.viewHeight = height;
    this.fitView();
  }

  /** 表示枠の大きさが変わったあと、キャンバスとカメラを合わせ直す */
  private fitView(): void {
    const { width, height } = this.view;
    this.scale.setGameSize(width, height);
    this.scale.refresh(); // 表示枠（#stage）の縦横比が変わったので、キャンバスを枠に合わせ直す
    this.cameras.main.setSize(width, height);
    this.cameras.main.setZoom(Phaser.Math.Clamp(this.zoom, this.minZoom, OfficeScene.MAX_ZOOM));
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

  static readonly MAX_ZOOM = 4;

  /** 拡大率（1＝標準） */
  get zoom(): number {
    return this.cameras.main.zoom;
  }

  /** 縮小の下限：オフィス全体が表示枠に収まるまで（標準より広い場合のみ縮小できる） */
  get minZoom(): number {
    const { width, height } = this.world;
    const { view } = this;
    return Math.min(1, view.width / width, view.height / height);
  }

  /** 表示枠に映るオフィスの広さ（ドット） */
  get visibleSize(): { width: number; height: number } {
    const z = this.zoom;
    return { width: this.view.width / z, height: this.view.height / z };
  }

  /**
   * 拡大率を変える。(fx, fy) は表示枠の中の基準点（0〜1）で、その点の下にあるものが動かないように拡縮する。
   */
  zoomTo(zoom: number, fx = 0.5, fy = 0.5): void {
    const cam = this.cameras.main;
    const next = Phaser.Math.Clamp(zoom, this.minZoom, OfficeScene.MAX_ZOOM);
    if (next === cam.zoom) return;
    const before = this.visibleSize;
    const wx = cam.scrollX + fx * before.width;
    const wy = cam.scrollY + fy * before.height;
    cam.setZoom(next);
    const after = this.visibleSize;
    cam.setScroll(wx - fx * after.width, wy - fy * after.height);
    this.scrollBy(0, 0);
  }

  /** 表示枠を動かす（オフィスの外には出ない）。実際に動いた量を返す */
  scrollBy(dx: number, dy: number): { dx: number; dy: number } {
    const cam = this.cameras.main;
    const before = { x: cam.scrollX, y: cam.scrollY };
    const { width: vw, height: vh } = this.visibleSize;
    // オフィスが表示枠より小さい向きは中央に置く
    const clamp = (v: number, size: number, total: number) =>
      total <= size ? (total - size) / 2 : Phaser.Math.Clamp(v, 0, total - size);
    cam.setScroll(clamp(cam.scrollX + dx, vw, this.world.width), clamp(cam.scrollY + dy, vh, this.world.height));
    return { dx: cam.scrollX - before.x, dy: cam.scrollY - before.y };
  }

  /** 部署の部屋が表示枠に入るように動かす */
  scrollToZone(zoneId: string): void {
    const z = this.zone(zoneId);
    if (!z) return;
    const cam = this.cameras.main;
    this.scrollBy(z.ox - 8 - cam.scrollX, z.oy - 8 - cam.scrollY);
  }

  /** オフィス全体の座標の範囲が表示枠に入るまで、足りない分だけ動かす */
  scrollIntoView(x: number, y: number, width: number, height: number): void {
    const { scrollX, scrollY } = this.cameras.main;
    const size = this.visibleSize;
    const need = (from: number, len: number, scroll: number, view: number) =>
      from < scroll ? from - scroll : Math.max(0, from + len - (scroll + view));
    this.scrollBy(need(x, width, scrollX, size.width), need(y, height, scrollY, size.height));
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
    const key = botTexKey(color, outfit);
    if (this.textures.exists(key)) return;
    const rows = botRows(outfit);
    const tex = this.textures.createCanvas(key, SPRITE_W, rows.length);
    if (!tex) return;
    paintRows(tex.getContext(), rows, 0, 0, botPalette(color));
    tex.refresh();
  }

  /** セッションの種類に合わせて見た目を変える：Claude Code=サングラス＋ヘッドホン、チャット=ノートパソコン、Cowork=作業着、スケジュールのタスク=ロボット */
  setAgentKind(agent: Agent, kind: SessionKind): void {
    const outfit: Outfit = kind === 'code' ? 'code' : kind === 'cowork' ? 'work' : kind === 'scheduler' ? 'robot' : 'plain';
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
