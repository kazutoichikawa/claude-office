import Phaser from 'phaser';
import { Agent, type AgentOptions } from '@/game/objects/Agent';
import { Chats } from '@/game/scenes/Chats';
import { crewSpots, entranceOf, exitOf, FACTORY_ID, statusAt, type CrewPlace } from '@/game/world/factoryLayout';
import { Floor, type FamilyLink } from '@/game/world/Floor';
import { doorOf, EXIT_ID, exitRoute, LOBBY_ID, movedPoint, officeExit, roomWalk, sameShape, within, type WorldLayout, type ZoneLayout } from '@/game/world/officeLayout';
import { botPalette, botRows, botTexKey, flushed, paintRows, smileRows, SPRITE_W, type Mark, type Outfit } from '@/game/world/sprites';
import { hallCells, hallRoute, nearestHall, nearestIn, type Point } from '@/domain/hallWalk';
import { SEATS_PER_DEPARTMENT } from '@/domain/rules';
import type { Due } from '@/domain/taskPlan';
import type { RunKind } from '@/domain/latestRun';
import type { SessionKind } from '@/domain/sessionState';
import { bus } from '@/core/EventBus';

/** キャンバスの細かさ（1ドットを何画素で描くか）。粗いと、Claude を半端な倍率で大きくしたときにドットの太さがそろわない */
export const RESOLUTION = 4;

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
  /** 半透明のゴーストにする */
  ghost?: boolean;
}

/** 工場にいる Claude と、その持ち場 */
export interface CrewMember extends CrewPlace {
  agentId: string;
  /** いま処理中か */
  busy: boolean;
  /** 期日の迫り具合 */
  due: Due | null;
}

/**
 * オフィス全体（複数部署の部屋）を表示するシーン。
 * Claude は addAgent で部署の部屋に入れ、removeAgent で外す。
 */
export class OfficeScene extends Phaser.Scene {
  static readonly KEY = 'office';

  world!: WorldLayout;
  readonly agents = new Map<string, Agent>();

  private floor!: Floor;
  /** 未配属の Claude が歩く通路（段の番号）。人数が変わっても、いる人の段は変えない */
  private hallOf = new Map<string, number>();
  private readonly chats = new Chats();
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
    this.cameras.main.setOrigin(0, 0).setZoom(RESOLUTION);
    this.onReady?.(this);
  }

  /** 工場で結ぶ、Jira のチケットの親子 */
  private familyLinks: FamilyLink[] = [];

  setFamilyLinks(links: FamilyLink[]): void {
    this.familyLinks = links;
  }

  update(): void {
    const now = performance.now();
    this.floor.draw((id) => this.agentsIn(id), now, this.familyLinks, (id) => this.agents.get(id));
    this.chats.update(now, this.agents, this.world);
    this.pointAgent();
    for (const a of [...this.agents.values()]) {
      a.update(now);
      if (a.gone) this.removeAgent(a.id);
    }
    for (const fn of this.frameListeners) fn(this);
  }

  /** カーソルの下の Claude（重なっていれば手前）を笑わせる。カーソルが止まっていても、歩いてきた Claude が気づくよう毎フレーム調べる */
  private pointAgent(): void {
    const { activePointer: p, isOver } = this.input;
    const agents = [...this.agents.values()];
    // ドラッグ中は、つまんでいる Claude の下にいる人を止めない
    const active = isOver && !p.wasTouch && !agents.some((a) => a.held);
    const at = this.toWorld(p.x / this.scale.width, p.y / this.scale.height);
    const hit = active ? this.agentAt(at.x, at.y) : undefined;
    if (hit) this.ensureBotTextures(hit.color, hit.outfit, true);
    for (const a of agents) a.point(a === hit);
  }

  /**
   * 部署の追加・削除のあと、オフィスをその場で組み直す（ページの読み込み直しはしない）。
   * 残る部署の Claude は部屋の中の位置を保って移し、無くなった部署の Claude は退席させる。
   */
  setWorld(world: WorldLayout): void {
    const from = this.world;
    this.world = world;
    this.floor.setWorld(world);
    if (this.dropped && from.halls.length && world.halls.length && sameShape(world, from)) Object.assign(this.dropped, movedPoint(from, world, this.dropped));
    for (const a of [...this.agents.values()]) {
      if (a.leaving || a.zoneId === LOBBY_ID || a.zoneId === FACTORY_ID) continue;
      const z = this.zone(a.zoneId);
      if (z) {
        a.setWalkArea(roomWalk(z), { x: z.ox, y: z.oy, width: z.width });
        if (a.isEntering) a.enter(doorOf(z));
      }
      else this.removeAgent(a.id);
    }
    // 通路の形が変わったら、部屋を横切って歩かないよう、その場で並び直す。大きさだけなら、いまいるところを保つ
    const changed = !sameShape(world, from);
    if (!changed) for (const a of this.staying(LOBBY_ID)) Object.assign(a, movedPoint(from, world, a));
    // 出ていく途中の Claude は、いまいるところから新しい出口へ向かい直す
    if (world.halls.length) for (const a of this.agents.values()) if (a.leaving) a.leave(exitRoute(world, a));
    if (changed) this.hallOf.clear();
    this.spreadHalls(changed);
    this.placeCrew(true); // 持ち場の広さが変わったら、立ち位置もその場で直す
    this.fitView();
  }

  /** 表示枠の大きさ（ドット）。どの部署も隠れないよう、オフィス全体をそのまま入れる */
  get view(): { width: number; height: number } {
    return { width: this.world.width, height: this.world.height };
  }

  /** 表示枠の大きさが変わったあと、キャンバスとカメラを合わせ直す */
  private fitView(): void {
    const { width, height } = this.view;
    this.scale.setGameSize(width * RESOLUTION, height * RESOLUTION);
    this.scale.refresh(); // 表示枠（#stage）の縦横比が変わったので、キャンバスを枠に合わせ直す
    this.cameras.main.setSize(width * RESOLUTION, height * RESOLUTION);
    this.cameras.main.setZoom(Phaser.Math.Clamp(this.zoom, 1, OfficeScene.MAX_ZOOM) * RESOLUTION);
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

  /** 拡大率（1＝標準。すべての部屋が見える） */
  get zoom(): number {
    return this.cameras.main.zoom / RESOLUTION;
  }

  /** 表示枠に映るオフィスの広さ（ドット） */
  get visibleSize(): { width: number; height: number } {
    const z = this.zoom;
    return { width: this.view.width / z, height: this.view.height / z };
  }

  /** 表示枠の中の位置（0〜1）→ オフィス全体の座標 */
  toWorld(fx: number, fy: number): { x: number; y: number } {
    const { width, height } = this.visibleSize;
    const s = this.scrollPos;
    return { x: s.x + fx * width, y: s.y + fy * height };
  }

  /**
   * 拡大率を変える。(fx, fy) は表示枠の中の基準点（0〜1）で、その点の下にあるものが動かないように拡縮する。
   */
  zoomTo(zoom: number, fx = 0.5, fy = 0.5): void {
    const cam = this.cameras.main;
    const next = Phaser.Math.Clamp(zoom, 1, OfficeScene.MAX_ZOOM);
    if (next === this.zoom) return;
    const before = this.visibleSize;
    const wx = cam.scrollX + fx * before.width;
    const wy = cam.scrollY + fy * before.height;
    cam.setZoom(next * RESOLUTION);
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

  /** その位置にある部屋の部署 */
  zoneAt(x: number, y: number): string | undefined {
    return this.world.zones.find((z) => x >= z.ox && x < z.ox + z.width && y >= z.oy && y < z.oy + z.height)?.dept.id;
  }

  /** その位置にいる Claude（重なっていれば手前） */
  agentAt(x: number, y: number): Agent | undefined {
    return [...this.agents.values()].filter((a) => !a.leaving && a.covers(x, y)).sort((a, b) => b.y - a.y)[0];
  }

  /** その位置に Claude を落とす先。オフィスなら部署の ID（部屋の外なら LOBBY_ID、右下の出口なら EXIT_ID）、工場ならタスクのステータス。無ければ null */
  dropAt(x: number, y: number): string | null {
    const { stations } = this.world;
    if (stations) return statusAt(stations, x, y);
    return within(officeExit(this.world), x, y) ? EXIT_ID : (this.zoneAt(x, y) ?? LOBBY_ID);
  }

  /** Claude がいまいるところ（dropAt と同じ形） */
  homeOf(a: Agent): string {
    return a.job?.kind ?? a.zoneId;
  }

  /** ドラッグ中の Claude を落とす先として光らせるところ（dropAt の値） */
  dropZone: string | null = null;

  setDropZone(zoneId: string | null): void {
    this.dropZone = zoneId;
    this.floor.dropZone = zoneId;
  }

  /** ドラッグで落とした場所か、Claude を作る場所（保存を待つあいだ。作るあいだは agentId が null で、target に来た新しい Claude のものになる）。移った先で、そこに現れる。inRoom は、落とした部屋の歩ける範囲の中での位置（0〜1）。人数で部屋の大きさが変わっても、同じあたりに出す */
  dropped: { agentId: string | null; target: string; x: number; y: number; inRoom: Point | null } | null = null;

  /** 別の部署か通路（target）に落とした。移り終えるまで、場所を覚えておく */
  drop(a: Agent, target: string): void {
    this.keepSpot(a.id, target, a);
  }

  /** 部署か通路（target）の (x, y) に、これから Claude を作る。できたら、そこに現れる */
  spawnAt(target: string, x: number, y: number): void {
    this.keepSpot(null, target, { x, y });
  }

  private keepSpot(agentId: string | null, target: string, p: Point): void {
    const z = this.zone(target);
    const area = z && roomWalk(z);
    const at = area && nearestIn(area, p);
    this.dropped = { agentId, target, x: p.x, y: p.y, inRoom: at ? { x: (at.x - area.x) / area.width, y: (at.y - area.y) / area.height } : null };
  }

  /** いまいる部屋か通路の中に落とした。その場所に現れる（工場では、持ち場の決まった位置に戻る） */
  land(a: Agent): void {
    if (a.job) {
      a.release();
      return;
    }
    const z = this.zone(a.zoneId);
    if (z) {
      a.land(nearestIn(roomWalk(z), a));
      return;
    }
    const at = nearestHall(this.world.halls, a);
    if (this.hallOf.get(a.id) !== at.row) {
      this.hallOf.set(a.id, at.row);
      this.spreadHalls();
    }
    a.land(at);
  }

  agentsIn(zoneId: string): Agent[] {
    return [...this.agents.values()].filter((a) => a.zoneId === zoneId);
  }

  /** 出ていく途中の人を除いた、その部署（か通路）の Claude */
  private staying(zoneId: string): Agent[] {
    return this.agentsIn(zoneId).filter((a) => !a.leaving);
  }

  /** 部署の部屋に Claude を入れて歩かせる。満席なら null。zoneId が LOBBY_ID なら、部屋の外の通路を歩かせる。enter なら、部屋の入口から歩いて入ってくる。ドラッグで落としたなら、落とした場所に現れる */
  addAgent(req: SeatRequest, enter = false): Agent | null {
    const station = this.world.stations?.[0];
    if (req.zoneId === FACTORY_ID) return station ? this.place({ ...req, seat: this.agentsIn(FACTORY_ID).length, walkArea: station }) : null; // 持ち場は setCrew で決める
    if (enter && this.dropped?.agentId === null && this.dropped.target === req.zoneId) this.dropped.agentId = req.id;
    if (req.zoneId === LOBBY_ID) {
      const at = this.dropped?.agentId === req.id ? nearestHall(this.world.halls, this.dropped) : null;
      const agent = this.place({ ...req, seat: this.agentsIn(LOBBY_ID).length, walkArea: this.world.halls[0] }, at);
      if (at) this.hallOf.set(agent.id, at.row);
      this.spreadHalls();
      if (at) agent.land(at);
      return agent;
    }
    const z = this.zone(req.zoneId);
    if (!z) return null;
    // 席番号は、一覧での並び順と部署の定員のために持つ
    const taken = new Set(this.staying(req.zoneId).map((a) => a.seat));
    const seat = [...Array(SEATS_PER_DEPARTMENT).keys()].find((s) => !taken.has(s));
    if (seat === undefined) return null;
    const area = roomWalk(z);
    const spot = this.dropped?.agentId === req.id ? this.dropped.inRoom : null;
    const at = spot && { x: area.x + spot.x * area.width, y: area.y + spot.y * area.height };
    const agent = this.place({ ...req, seat, walkArea: area, room: { x: z.ox, y: z.oy, width: z.width } }, at);
    if (at) agent.land(at);
    else if (enter) agent.enter(doorOf(z));
    return agent;
  }

  /** 未配属の人数や通路の形が変わったら、通路の持ち場を分け直す。新しく来た人は、いちばん空いている段へ */
  private spreadHalls(jump = false): void {
    const { halls } = this.world;
    const groups: Agent[][] = halls.map(() => []);
    const fresh: Agent[] = [];
    for (const a of this.staying(LOBBY_ID)) (groups[this.hallOf.get(a.id) ?? -1] ?? fresh).push(a);
    for (const a of fresh) {
      const row = groups.reduce((best, g, i) => (g.length < groups[best].length ? i : best), 0);
      groups[row].push(a);
      this.hallOf.set(a.id, row);
    }
    for (const [row, group] of groups.entries()) {
      const hall = halls[row];
      const cells = hallCells(hall, group.length);
      for (const [i, a] of group.entries()) a.roam(cells[i], (from) => hallRoute(from, cells[i], hall), jump || fresh.includes(a));
    }
  }

  private crew: CrewMember[] = [];

  /** 工場の Claude の持ち場を決める。enter なら、新しく来た人は入口から歩いてくる */
  setCrew(crew: CrewMember[], enter: boolean): void {
    this.crew = crew;
    this.placeCrew(false, enter);
  }

  private placeCrew(jump: boolean, enter = false): void {
    const { stations, lounge } = this.world;
    if (!stations) return;
    const spots = crewSpots(this.world, this.crew);
    for (const [i, { agentId, kind, busy, due }] of this.crew.entries()) {
      const a = this.agents.get(agentId);
      const spot = spots[i];
      const area = kind === 'lounge' ? lounge : stations.find((s) => s.kind === kind);
      if (!a || a.leaving || !spot || !area) continue;
      const at = jump ? spot : a.job ? undefined : enter && kind !== 'lounge' ? entranceOf(stations) : spot;
      if (due === 'late') this.ensureBotTextures(flushed(a.color), a.outfit);
      a.assign({ kind, busy, due, ...spot }, area, at);
    }
  }

  /** 仕事を終えた Claude に、工場の出荷口でお金を渡して退場させる */
  dismiss(id: string): void {
    const { stations } = this.world;
    const a = this.agents.get(id);
    if (!a || !stations) return;
    this.ensureBotTextures(a.color, a.outfit, true);
    a.finish(exitOf(stations));
  }

  /** 削除された Claude を、オフィスの出口か工場の出荷口まで歩かせて、退場させる */
  walkOut(id: string): void {
    const { stations } = this.world;
    const a = this.agents.get(id);
    if (!a || a.leaving) return;
    if (stations) {
      const { x, y } = exitOf(stations);
      a.leave([{ x, y: y + 14 }, { x, y }]);
      return;
    }
    a.leave(exitRoute(this.world, a));
    if (a.zoneId === LOBBY_ID) {
      this.hallOf.delete(id);
      this.spreadHalls();
    }
    bus.emit('agent:removed', { agentId: id, zoneId: a.zoneId }); // 席は、もう空いた
  }

  private place(req: Omit<AgentOptions, 'x' | 'y' | 'landed'>, at: Point | null = null): Agent {
    const area = req.walkArea;
    const opts = {
      ...req,
      landed: !!at,
      x: at?.x ?? area.x + Math.random() * area.width,
      y: at?.y ?? area.y + Math.random() * area.height,
    };
    this.removeAgent(opts.id);
    this.ensureBotTextures(opts.color);
    const agent = new Agent(this, opts);
    agent.onPress((a, clientX, clientY) => bus.emit('agent:press', { agentId: a.id, sessionId: a.sessionId, clientX, clientY }));
    this.agents.set(agent.id, agent);
    bus.emit('agent:added', { agentId: agent.id, zoneId: agent.zoneId });
    return agent;
  }

  /** Claude の色・服装のドット絵テクスチャを（まだ無ければ）作る */
  private ensureBotTextures(color: string, outfit: Outfit = 'plain', smile = false): void {
    const key = botTexKey(color, outfit, smile);
    if (this.textures.exists(key)) return;
    const rows = smile ? smileRows(outfit) : botRows(outfit);
    const tex = this.textures.createCanvas(key, SPRITE_W, rows.length);
    if (!tex) return;
    paintRows(tex.getContext(), rows, 0, 0, botPalette(color));
    tex.refresh();
  }

  /** セッションの種類に合わせて見た目を変える：Claude Code=サングラス＋ヘッドホン、Cowork=メガネ、スケジュールのタスク=Claude 型のロボット（runner が cowork なら、ロボットもメガネをかける）。jira なら、その上に Jira の青い服と、階層のしるし（mark：王冠か、小さい体） */
  setAgentKind(agent: Agent, kind: SessionKind, jira = false, mark?: Mark, runner?: RunKind): void {
    const robot = runner === 'cowork' ? 'robot-glasses' : 'robot';
    const base = kind === 'code' ? 'code' : kind === 'cowork' ? 'glasses' : kind === 'scheduler' ? robot : 'plain';
    const clothes = jira ? (`jira-${base}` as const) : base;
    const outfit: Outfit = mark ? `${clothes}+${mark}` : clothes;
    this.ensureBotTextures(agent.color, outfit);
    agent.setLook(outfit);
  }

  /** その場で着替える。before は、着替える前のテクスチャ（いまの見た目が、着替えたあと） */
  changeClothes(agent: Agent, before: string): void {
    this.ensureBotTextures(agent.color, agent.outfit, true);
    agent.changeClothes(before);
  }

  removeAgent(id: string): void {
    const a = this.agents.get(id);
    if (!a) return;
    a.destroy();
    this.agents.delete(id);
    if (a.zoneId === LOBBY_ID) {
      this.hallOf.delete(id);
      this.spreadHalls();
    }
    bus.emit('agent:removed', { agentId: id, zoneId: a.zoneId });
  }
}
