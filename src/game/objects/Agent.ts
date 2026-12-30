import Phaser from 'phaser';
import { botTexKey, type Outfit } from '../world/sprites';
import { createAgentFx, FURNITURE_RECT, type AgentFx, type Box } from '../world/officeLayout';

/**
 * 仕草。still=歩き回る / raise=立ち止まって跳ねる（承認待ち）/ ponder=立ち止まってゆっくり上下（回答待ち）
 * / hop=歩き回り、休むたびに跳ねる（セッション未作成）
 */
export type Pose = 'still' | 'raise' | 'ponder' | 'hop';

/** hop：1.4 秒ごとに 0.36 秒かけて 4 ドット跳ぶ */
const HOP_EVERY = 1400;
const HOP_DUR = 360;
const HOP_HEIGHT = 4;

/** 歩く速さ（ドット/秒）。家具を使いに行くときは急ぐ */
const WALK_SPEED = 11;
const HURRY_SPEED = 45;
/** 着いてから立ち止まる長さ（ミリ秒） */
const REST_MIN = 800;
const REST_MAX = 3200;
/** 足の色 */
const FOOT = 0x141824;

export interface AgentOptions {
  id: string;
  name: string;
  /** 体の色（#rrggbb） */
  color: string;
  zoneId: string;
  seat: number;
  /** ワールド座標での胴体の下端 */
  x: number;
  y: number;
  sessionId?: string;
  /** 歩き回る範囲（部署の部屋か、未紐づけの広場） */
  walkArea: Box;
  /** 部署の部屋の左上（家具の位置の基準）。広場なら無し */
  room?: { x: number; y: number };
}

/**
 * 部署の部屋（未紐づけなら広場）を歩き回る Claude。(x, y) は胴体の下端。
 * 作業の台本で家具を使うあいだは、その家具の前まで行って立つ。
 */
export class Agent {
  readonly id: string;
  /** 名札に出す名前（名前を変更すると変わる） */
  name: string;
  readonly color: string;
  readonly zoneId: string;
  readonly seat: number;
  readonly sessionId?: string;
  readonly fx: AgentFx = createAgentFx();

  x: number;
  y: number;
  /** 状態に応じた仕草 */
  pose: Pose = 'still';
  /** 服装（セッションの種類で変わる） */
  outfit: Outfit = 'plain';
  private walkArea: Box;
  private room?: { x: number; y: number };
  private target: { x: number; y: number } | null = null;
  private restUntil = 0;
  private lastNow = 0;
  /** つまみ上げられている */
  private held = false;
  /** 離されて、元の場所へ急いで戻っている */
  private hurrying = false;

  private body: Phaser.GameObjects.Image;
  /** 腰と、左右の足 */
  private feet: Phaser.GameObjects.Rectangle[];

  constructor(scene: Phaser.Scene, opts: AgentOptions) {
    this.id = opts.id;
    this.name = opts.name;
    this.color = opts.color;
    this.zoneId = opts.zoneId;
    this.seat = opts.seat;
    this.sessionId = opts.sessionId;
    this.x = opts.x;
    this.y = opts.y;
    this.walkArea = opts.walkArea;
    this.room = opts.room;

    this.body = scene.add.image(0, 0, botTexKey(this.color)).setOrigin(0, 0);
    this.body.setInteractive({ useHandCursor: true });
    this.feet = [6, 2, 2].map((w) => scene.add.rectangle(0, 0, w, 1, FOOT).setOrigin(0, 0));
  }

  /** 胴体の下端から頭のてっぺんまでの高さ（ロボットはアンテナの分だけ高い） */
  get height(): number {
    return this.body.height;
  }

  /** 服装を変える（服装のテクスチャはシーンが用意しておく） */
  setLook(outfit: Outfit): void {
    this.outfit = outfit;
    this.body.setTexture(botTexKey(this.color, outfit));
  }

  /** 押されたとき（画面上の位置つき） */
  onPress(fn: (agent: Agent, clientX: number, clientY: number) => void): void {
    this.body.on(Phaser.Input.Events.POINTER_DOWN, (p: Phaser.Input.Pointer) => {
      const e = p.event;
      const at = 'touches' in e ? e.touches[0] : e;
      if (p.button === 0 && at) fn(this, at.clientX, at.clientY);
    });
  }

  /** つまみ上げる。(x, y) は持っている頭の位置。離すまで足をバタバタさせる */
  hold(x: number, y: number): void {
    this.held = true;
    this.target = null;
    this.x = x;
    this.y = y + this.height - 3;
  }

  /** 離す。元の場所へ急いで戻る。stay なら、歩く範囲の中でいまの位置にいちばん近い所に立つ */
  release(stay = false): void {
    if (!this.held) return;
    this.held = false;
    const area = this.walkArea;
    this.target = stay
      ? { x: Phaser.Math.Clamp(this.x, area.x, area.x + area.width), y: Phaser.Math.Clamp(this.y, area.y, area.y + area.height) }
      : { x: area.x + Math.random() * area.width, y: area.y + Math.random() * area.height };
    this.hurrying = true;
  }

  resetFx(): void {
    Object.assign(this.fx, createAgentFx());
  }

  /** 使っている家具の前（無ければ null） */
  private furnitureSpot(): { x: number; y: number } | null {
    const key = this.fx.highlight;
    if (!key || !this.room) return null;
    const [x, , w] = FURNITURE_RECT[key];
    return { x: this.room.x + x + w / 2, y: this.walkArea.y };
  }

  /** 行き先を決めて進み、着いたら少し休む。承認待ち・回答待ちのあいだは立ち止まる */
  update(now: number): void {
    // 画面が隠れていたあとに一気に進まないよう、1回に進む時間を抑える
    const dt = Math.min(100, now - (this.lastNow || now)) / 1000;
    this.lastNow = now;
    if (this.held) {
      this.dangle(now);
      return;
    }
    const spot = this.furnitureSpot();
    if (this.pose === 'raise' || this.pose === 'ponder') this.target = null;
    else if (spot) this.target = spot.x === this.x && spot.y === this.y ? null : spot;
    else if (!this.target && now >= this.restUntil) {
      const area = this.walkArea;
      this.target = { x: area.x + Math.random() * area.width, y: area.y + Math.random() * area.height };
    }
    let lift = 0;
    let step = -1;
    if (this.target) {
      const dx = this.target.x - this.x;
      const dy = this.target.y - this.y;
      const len = Math.hypot(dx, dy);
      const hurry = !!spot || this.hurrying;
      const move = (hurry ? HURRY_SPEED : WALK_SPEED) * dt;
      if (Math.abs(dx) > 1) this.body.setFlipX(dx < 0); // 元の絵は右を見ている
      if (len <= move) {
        this.x = this.target.x;
        this.y = this.target.y;
        this.target = null;
        this.hurrying = false;
        this.restUntil = now + REST_MIN + Math.random() * (REST_MAX - REST_MIN);
      } else {
        this.x += (dx / len) * move;
        this.y += (dy / len) * move;
        step = Math.floor(now / (hurry ? 90 : 170)) % 2;
        lift = step;
      }
    } else if (this.pose === 'raise' || this.pose === 'hop') {
      const t = (now + this.seat * 170) % HOP_EVERY;
      lift = t < HOP_DUR ? Math.round(Math.sin((t / HOP_DUR) * Math.PI) * HOP_HEIGHT) : 0;
    } else if (this.pose === 'ponder') lift = Math.floor(now / 600) % 2;

    const x0 = Math.round(this.x);
    const y0 = Math.round(this.y) - lift;
    this.body.setPosition(x0 - 6, y0 - this.height);
    const [hip, footL, footR] = this.feet;
    hip.setPosition(x0 - 3, y0);
    // 歩いているあいだは片足ずつ上げる
    footL.setSize(2, 1).setPosition(x0 - 3, y0 + (step === 0 ? 0 : 1));
    footR.setSize(2, 1).setPosition(x0 + 1, y0 + (step === 1 ? 0 : 1));
    for (const o of this.parts()) o.setDepth(100 + this.y);
  }

  /** つまみ上げられているあいだ：伸ばした足を交互にバタバタさせる。どの部屋よりも手前に描く */
  private dangle(now: number): void {
    const kick = Math.floor(now / 80) % 2;
    const x0 = Math.round(this.x);
    const y0 = Math.round(this.y);
    this.body.setPosition(x0 - 6, y0 - this.height);
    const [hip, footL, footR] = this.feet;
    hip.setPosition(x0 - 3, y0);
    // 蹴り出した足は外へ短く、もう片方は下へ長く
    footL.setSize(2, kick ? 2 : 4).setPosition(x0 - (kick ? 5 : 3), y0 + 1);
    footR.setSize(2, kick ? 4 : 2).setPosition(x0 + (kick ? 1 : 3), y0 + 1);
    for (const o of this.parts()) o.setDepth(100_000);
  }

  /** 部屋が動いた・広さが変わった（部署の増減や並び替え）→ 部屋の中の位置を保って移し、範囲に収める */
  setWalkArea(area: Box, room?: { x: number; y: number }): void {
    const x = this.x + area.x - this.walkArea.x;
    const y = this.y + area.y - this.walkArea.y;
    this.walkArea = area;
    this.room = room;
    this.target = null;
    this.x = Math.min(Math.max(x, area.x), area.x + area.width);
    this.y = Math.min(Math.max(y, area.y), area.y + area.height);
  }

  /** 歩く範囲だけを変える。もう歩いていれば今いる場所から歩いて移り、登場する前か jump なら範囲の中から始める */
  roam(area: Box, jump = false): void {
    this.walkArea = area;
    if (jump || this.lastNow === 0) {
      this.x = area.x + Math.random() * area.width;
      this.y = area.y + Math.random() * area.height;
    }
    this.target = null;
    this.restUntil = 0;
  }

  private parts() {
    return [this.body, ...this.feet];
  }

  destroy(): void {
    for (const o of this.parts()) o.destroy();
  }
}
