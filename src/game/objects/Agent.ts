import Phaser from 'phaser';
import { armColor, botTexKey, handColor, ROBOT_ARM, ROBOT_HAND, WORK_ARM, type Outfit } from '../world/sprites';
import { createAgentFx, type AgentFx } from '../world/officeLayout';

/**
 * 仕草。typing=キーボードを叩く / raise=手を挙げて振る（承認待ち）/ ponder=ゆっくり首をかしげる（回答待ち）
 * / still=じっとしている（待機中）/ hop=ぴょんと跳ねる（セッション未作成）
 */
export type Pose = 'still' | 'typing' | 'raise' | 'ponder' | 'hop';

/** hop：1.4 秒ごとに 0.36 秒かけて 4 ドット跳ぶ */
const HOP_EVERY = 1400;
const HOP_DUR = 360;
const HOP_HEIGHT = 4;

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
}

/**
 * 席に座って働く Claude。(x, y) は胴体の下端。
 * 机の奥で手前を向いて座り（下半身は机の陰）、タイピング中は体と手が揺れる。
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
  /** シナリオ（作業の台本）が動かすタイピング */
  typing = false;
  /** 状態に応じた仕草（typing 中はタイピングが優先） */
  pose: Pose = 'still';
  /** 服装（セッションの種類で変わる） */
  outfit: Outfit = 'plain';
  /** 机の PC（チャットのセッションならノートパソコン） */
  device: 'desktop' | 'laptop' = 'desktop';

  private body: Phaser.GameObjects.Image;
  private armL: Phaser.GameObjects.Rectangle;
  private armR: Phaser.GameObjects.Rectangle;
  private handL: Phaser.GameObjects.Rectangle;
  private handR: Phaser.GameObjects.Rectangle;

  constructor(scene: Phaser.Scene, opts: AgentOptions) {
    this.id = opts.id;
    this.name = opts.name;
    this.color = opts.color;
    this.zoneId = opts.zoneId;
    this.seat = opts.seat;
    this.sessionId = opts.sessionId;
    this.x = opts.x;
    this.y = opts.y;

    this.body = scene.add.image(0, 0, botTexKey(this.color)).setOrigin(0, 0);
    this.armL = scene.add.rectangle(0, 0, 1, 4, armColor(this.color)).setOrigin(0, 0);
    this.armR = scene.add.rectangle(0, 0, 1, 4, armColor(this.color)).setOrigin(0, 0);
    this.handL = scene.add.rectangle(0, 0, 2, 2, handColor(this.color)).setOrigin(0, 0);
    this.handR = scene.add.rectangle(0, 0, 2, 2, handColor(this.color)).setOrigin(0, 0);
    this.body.setInteractive({ useHandCursor: true });
  }

  /** 服装と PC を変える（服装のテクスチャはシーンが用意しておく） */
  setLook(outfit: Outfit, device: 'desktop' | 'laptop'): void {
    this.outfit = outfit;
    this.device = device;
    this.body.setTexture(botTexKey(this.color, outfit));
    const arm = outfit === 'work' ? WORK_ARM : outfit === 'robot' ? ROBOT_ARM : armColor(this.color);
    const hand = outfit === 'robot' ? ROBOT_HAND : handColor(this.color);
    this.armL.setFillStyle(arm);
    this.armR.setFillStyle(arm);
    this.handL.setFillStyle(hand);
    this.handR.setFillStyle(hand);
  }

  onClick(fn: (agent: Agent) => void): void {
    this.body.on(Phaser.Input.Events.POINTER_DOWN, () => fn(this));
  }

  resetFx(): void {
    Object.assign(this.fx, createAgentFx());
    this.typing = false;
  }

  update(now: number): void {
    const ph = Math.floor(now / 180) % 2;
    const pose: Pose = this.typing ? 'typing' : this.pose;
    const x0 = Math.round(this.x);
    const y0 = Math.round(this.y);
    let bodyDy = 0;
    // 机の上の手（左右）。仕草で位置を変える
    let lh: [number, number] = [x0 - 5, y0 + 4];
    let rh: [number, number] = [x0 + 3, y0 + 4];
    let ra: [number, number] = [x0 + 4, y0];
    switch (pose) {
      case 'typing':
        bodyDy = ph;
        lh = [x0 - 5, y0 + 4 + ph];
        rh = [x0 + 3, y0 + 4 + (1 - ph)];
        break;
      case 'raise': {
        // 右手を挙げて左右に振る
        const wave = Math.floor(now / 250) % 2;
        ra = [x0 + 6, y0 - 9];
        rh = [x0 + 6 + wave, y0 - 12];
        break;
      }
      case 'ponder':
        // ゆっくり上下（考え中）。右手はあごに
        bodyDy = Math.floor(now / 600) % 2;
        rh = [x0 + 3, y0 - 2];
        break;
      case 'hop': {
        // ぴょんと跳ねる（席ごとに少しずらす）。腕と手も一緒に上がる
        const t = (now + this.seat * 170) % HOP_EVERY;
        bodyDy = t < HOP_DUR ? Math.round(Math.sin((t / HOP_DUR) * Math.PI) * HOP_HEIGHT) : 0;
        break;
      }
      case 'still':
        break;
    }
    // hop は腕と手も体と一緒に動かす
    const lift = pose === 'hop' ? bodyDy : 0;
    this.body.setPosition(x0 - 6, y0 - 11 - bodyDy);
    this.armL.setPosition(x0 - 5, y0 - lift);
    this.armR.setPosition(ra[0], ra[1] - lift);
    this.handL.setPosition(lh[0], lh[1] - lift);
    this.handR.setPosition(rh[0], rh[1] - lift);
    const depth = 100 + this.y;
    for (const o of this.parts()) o.setDepth(depth);
  }

  private parts() {
    return [this.body, this.armL, this.armR, this.handL, this.handR];
  }

  destroy(): void {
    for (const o of this.parts()) o.destroy();
  }
}
