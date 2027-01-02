import Phaser from 'phaser';
import { botTexKey, flushed, isMini, type Outfit } from '@/game/world/sprites';
import type { Point } from '@/domain/hallWalk';
import type { Due } from '@/domain/taskPlan';
import { batonAt, commandAt, stamp, type Place } from '@/game/world/factoryLayout';
import { fillRect } from '@/game/world/paint';
import { createAgentFx, furnitureRect, type AgentFx, type Box } from '@/game/world/officeLayout';

/**
 * 仕草。still=歩き回る / raise=立ち止まって跳ねる（承認待ち）/ ponder=立ち止まってゆっくり上下（回答待ち）
 * / hop=歩き回り、休むたびに跳ねる（セッション未作成）
 */
export type Pose = 'still' | 'raise' | 'ponder' | 'hop';

/** 絵のドットに対する、体の大きさ */
const SIZE = 1.32;

/** hop：1.4 秒ごとに 0.36 秒かけて 4 ドット跳ぶ */
const HOP_EVERY = 1400;
const HOP_DUR = 360;
const HOP_HEIGHT = 4;

/** 歩く速さ（ドット/秒）。家具を使いに行くときは急ぐ */
const WALK_SPEED = 11;
const HURRY_SPEED = 45;
const RUSH_SPEED = 24;
/** 着いてから立ち止まる長さ（ミリ秒） */
const REST_MIN = 800;
const REST_MAX = 3200;
/** 会話のようす。talk=話す / listen=聞く / laugh=笑う */
export type Speech = 'talk' | 'listen' | 'laugh';

/** 足の色 */
const FOOT = 0x141824;

/** ゴースト：透け具合と、すその色（Jira の青い服の続き）、浮く高さ */
const GHOST_ALPHA = 0.5;
const GHOST_HEM = 0x0b57d0;
const GHOST_FLOAT = 4;

/** いまの位置から次に歩く道順（通る点の並び。最後が行き先） */
export type Route = (from: Point) => Point[];

/** 工場の持ち場での仕事。(x, y) は立ち位置、busy は Claude がいま処理中か */
export interface Job {
  kind: Place;
  x: number;
  y: number;
  busy: boolean;
  /** 期日の迫り具合。soon=汗をかいて急ぐ / late=体が赤くなり、慌てて走り回っては仕事に戻る */
  due: Due | null;
}
/** 持ち場で行ったり来たりする幅（TODO は台車を押す、レビュー中は製品の両側から見る） */
const PACE: Partial<Record<Place, number>> = { todo: 13, review: 14 };
/** 出荷口の手前でお金を受け取っている長さ（ミリ秒）と、立つところの出荷口からの距離 */
const PAY_MS = 1_900;
const PAY_AT = 14;
/** 期日を過ぎた Claude が、走り回る長さとくり返しの長さ（ミリ秒）、走る幅 */
const PANIC_MS = 2_600;
const PANIC_EVERY = 6_000;
const PANIC_RUN = 17;
/** これより遠い持ち場へは急いで行く */
const FAR = 30;
/** ドロップした場所に「ぽんっ」と現れる長さ（ミリ秒）と、いちばん大きくなるときの倍率 */
const POP_MS = 280;
const POP_SCALE = 1.35;
/** 現れるときに散る、煙の点の数 */
const PUFFS = 8;
/** 着替え（ミリ秒）：カーテンが下りきる → 服が替わる → 上がり始める → 上がりきる → 見せ終わる */
const CHANGE = { closed: 260, swap: 750, open: 1_250, done: 1_550, end: 2_500 };
/** 部屋に入るとき、入口からこれだけ外の通路から歩き始める */
const OUTSIDE = 18;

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
  /** 歩き回る範囲（部署の部屋か、通路の持ち場） */
  walkArea: Box;
  /** 部署の部屋の左上（家具の位置の基準）。未配属なら無し */
  room?: { x: number; y: number; width: number };
  /** ドラッグで落とした場所から始める */
  landed?: boolean;
  /** 半透明のゴーストにする */
  ghost?: boolean;
}

/**
 * 部署の部屋（未配属なら、部屋の外の通路）を歩き回る Claude。(x, y) は胴体の下端。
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
  private walkArea: Box;
  private room?: { x: number; y: number; width: number };
  private target: { x: number; y: number } | null = null;
  /** 通路を歩くときの、次の道順を決める関数と、その残り */
  private route: Route | null = null;
  private path: Point[] = [];
  private restUntil = 0;
  private lastNow = 0;
  /** つまみ上げられている */
  held = false;
  /** カーソルが乗っている（シーンが毎フレーム決める） */
  private pointed = false;
  /** 離されて戻るところ。カーソルから一度離れるまでは、立ち止まらない */
  private returning = false;
  /** 離されて、元の場所へ急いで戻っている */
  private hurrying = false;

  /** ドロップした場所に現れ始めた時刻（現れ終わっていれば null） */
  private poppedAt: number | null = null;

  /** 着替え始めた時刻と、着替える前のテクスチャ、体を隠すカーテン */
  private changing: { at: number; before: string; curtain: Phaser.GameObjects.Graphics } | null = null;

  /** 部屋の入口を通って、中へ歩いている（着くまで、承認待ちでも立ち止まらない） */
  private entering = false;

  /** 工場での仕事（部署や通路にいるなら null） */
  job: Job | null = null;
  /** 完了したか、削除されて、出口へ向かっている */
  leaving = false;
  /** 出ていく前に、お金を受け取る（削除されたなら受け取らない） */
  private paying = false;
  /** お金を受け取り始めた時刻（まだなら null） */
  paidAt: number | null = null;
  /** 出口から出た（シーンが外す） */
  gone = false;

  /** 会話：立つ場所・向き・いまのようす（近寄っているあいだは null） */
  private meet: { x: number; y: number; faceLeft: boolean; speech: Speech | null } | null = null;
  /** 話しているあいだ口元に出す点 */
  private marks: Phaser.GameObjects.Rectangle[] = [];

  private body: Phaser.GameObjects.Image;
  outfit: Outfit = 'plain';
  /** 半透明のゴースト（自分の担当でないチケット）。足が無く、宙に浮く */
  private readonly ghost: boolean;
  /** 腰と、左右の足（ゴーストでは、ゆれるすそ） */
  private feet: Phaser.GameObjects.Rectangle[];

  constructor(private readonly scene: Phaser.Scene, opts: AgentOptions) {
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
    if (opts.landed) this.lastNow = performance.now();

    this.body = scene.add.image(0, 0, botTexKey(this.color)).setOrigin(0, 0);
    this.body.setInteractive({ cursor: 'grab' }); // 部屋の Claude は、つまんで移すだけ（工場では押せるので assign で変える）
    this.ghost = !!opts.ghost;
    const foot = this.ghost ? GHOST_HEM : FOOT;
    this.feet = [6, 2, 2].map((w) => scene.add.rectangle(0, 0, w, 1, foot).setOrigin(0, 0));
    if (this.ghost) for (const o of this.parts()) o.setAlpha(GHOST_ALPHA);
  }

  /** 胴体の下端から頭のてっぺんまでの高さ（ロボットはアンテナの分だけ高い） */
  get height(): number {
    return this.body.height * SIZE;
  }

  /** 体の小さい Claude（サブタスク） */
  get mini(): boolean {
    return isMini(this.outfit);
  }

  /** 服装を変える（服装のテクスチャはシーンが用意しておく） */
  setLook(outfit: Outfit): void {
    this.outfit = outfit;
    this.body.setTexture(botTexKey(this.color, outfit));
  }

  /** (x, y) が体の上か。跳ねて絵が上下しても変わらないよう、足元を基準にする */
  covers(x: number, y: number): boolean {
    return Math.abs(x - this.x) <= 6 * SIZE && y >= this.y - this.height && y <= this.y + 2;
  }

  /** カーソルが乗った・外れた。笑顔のテクスチャはシーンが用意しておく */
  point(on: boolean): void {
    this.pointed = on;
    if (!on) this.returning = false;
  }

  /** カーソルを乗せられて、立ち止まってこちらに笑っている */
  get greeting(): boolean {
    return this.pointed && !this.returning && !this.held && !this.leaving;
  }

  /** いまの顔にする：カーソルが乗っているか、お金を受け取ったら笑顔（正面を向いた顔）、期日を過ぎていれば赤くなる（点滅） */
  private dress(now: number): void {
    const t = this.changing ? now - this.changing.at : null;
    if (this.changing && t !== null && t < CHANGE.swap) {
      if (this.body.texture.key !== this.changing.before) this.body.setTexture(this.changing.before);
      return;
    }
    const red = !this.leaving && !this.greeting && this.job?.due === 'late' && now % 700 < 450;
    const key = botTexKey(red ? flushed(this.color) : this.color, this.outfit, this.paidAt !== null || this.greeting || t !== null);
    if (this.body.texture.key !== key) this.body.setTexture(key);
  }

  /** 押されたとき（画面上の位置つき） */
  onPress(fn: (agent: Agent, clientX: number, clientY: number) => void): void {
    this.body.on(Phaser.Input.Events.POINTER_DOWN, (p: Phaser.Input.Pointer) => {
      const e = p.event;
      const at = 'touches' in e ? e.touches[0] : e;
      // control + クリックは右クリック
      if (p.button === 0 && !e.ctrlKey && at) fn(this, at.clientX, at.clientY);
    });
  }

  /** つまみ上げる。(x, y) は持っている頭の位置。離すまで足をバタバタさせる */
  hold(x: number, y: number): void {
    this.endMeeting();
    this.stopChanging();
    this.held = true;
    this.entering = false;
    this.poppedAt = null;
    this.stopWalking();
    this.x = x;
    this.y = y + this.height - 3;
  }

  /** ドロップされた場所に、ぽんっと現れる */
  land({ x, y }: Point): void {
    this.held = false;
    this.entering = false;
    this.hurrying = false;
    this.stopWalking();
    this.x = x;
    this.y = y;
    const now = performance.now();
    this.restUntil = now + REST_MIN;
    this.poppedAt = now;
    for (let i = 0; i < PUFFS; i++) {
      const angle = (i / PUFFS) * Math.PI * 2;
      const puff = this.scene.add.rectangle(x, y - 6, 2, 2, 0xffffff).setDepth(99 + y);
      this.scene.tweens.add({
        targets: puff, x: x + Math.cos(angle) * 15, y: y - 6 + Math.sin(angle) * 11, alpha: 0,
        duration: POP_MS * 1.4, ease: 'Quad.easeOut', onComplete: () => puff.destroy(),
      });
    }
  }

  /** 現れるあいだの倍率：何も無いところから少し大きくなって、元の大きさに落ち着く */
  private pop(now: number): number {
    if (this.poppedAt === null) return 1;
    const t = Math.min(1, Math.max(0, (now - this.poppedAt) / POP_MS));
    if (t === 1) this.poppedAt = null;
    return t < 0.5 ? (t / 0.5) * POP_SCALE : POP_SCALE - ((t - 0.5) / 0.5) * (POP_SCALE - 1);
  }

  /** 絵のドットのまま置いた体と足を、足元 (x0, y0) を中心に拡大する */
  private grow(scale: number, x0: number, y0: number): void {
    for (const o of this.parts()) o.setScale(scale).setPosition(x0 + (o.x - x0) * scale, y0 + (o.y - y0) * scale);
  }

  /** 離す。元の場所へ急いで戻る（工場なら持ち場へ） */
  release(): void {
    if (!this.held) return;
    this.held = false;
    this.returning = true;
    if (this.job) {
      this.restUntil = 0;
      this.hurrying = this.isFar(this.job);
      return;
    }
    const area = this.walkArea;
    this.target = { x: area.x + Math.random() * area.width, y: area.y + Math.random() * area.height };
    this.hurrying = true;
  }

  /** 部屋の入口（door）の外から、歩いて中に入る。もう入りかけていれば、いまの位置から道順だけを決め直す */
  enter(door: Point): void {
    const { x, y, width, height } = this.walkArea;
    if (!this.entering) this.y = door.y + OUTSIDE;
    const inside = this.y <= y + height;
    if (!inside) this.x = door.x;
    this.entering = true;
    this.hurrying = true;
    this.path = [...(inside ? [] : [{ x: door.x, y: y + height }]), { x: x + Math.random() * width, y: y + Math.random() * height }];
    this.target = this.path.shift() ?? null;
  }

  get facesLeft(): boolean {
    return this.body.flipX;
  }

  /** 工場の持ち場に着いて、仕事をしている */
  get working(): boolean {
    return !!this.job && !this.target && !this.changing && !this.held && !this.greeting && this.pose === 'still';
  }

  /** 監督室の指揮台に立って、指揮している（❗ が出ていても続ける） */
  get directing(): boolean {
    return this.job?.kind === 'lounge' && !this.target && !this.held && !this.leaving && !this.greeting && (this.pose === 'still' || this.pose === 'hop');
  }

  /** 工場の持ち場を決める（期日を過ぎた仕事なら、赤いテクスチャはシーンが用意しておく）。離れていれば急いで行く。at があれば、そこから始める */
  assign(job: Job, area: Box, at?: Point): void {
    if (at) Object.assign(this, { x: at.x, y: at.y });
    const same = this.job?.x === job.x && this.job.y === job.y && this.job.kind === job.kind;
    this.job = job;
    if (this.body.input) this.body.input.cursor = 'pointer';
    this.walkArea = area;
    if (same && !at) return;
    this.target = null;
    this.restUntil = 0;
    this.hurrying = this.isFar(job);
  }

  private isFar(to: Point): boolean {
    return Math.hypot(to.x - this.x, to.y - this.y) > FAR;
  }

  /** 仕事を終えて、(x, y) の出荷口へ行き、手前でお金を受け取ってから、笑顔で出ていく。笑顔のテクスチャはシーンが用意しておく */
  finish({ x, y }: Point): void {
    this.paying = true;
    this.leave([{ x, y: y + PAY_AT }]);
  }

  /** 道順（最後が出口）のとおりに歩いて、出ていく */
  leave(route: Point[]): void {
    this.endMeeting();
    this.stopChanging();
    this.leaving = true;
    this.held = false;
    this.entering = false;
    this.path = [...route];
    this.target = this.path.shift() ?? null;
    this.hurrying = true;
  }

  /** 期日が近いか、処理中：道具を速く動かす */
  get rushing(): boolean {
    return !!this.job && (this.job.busy || !!this.job.due);
  }

  /** 期日を過ぎて、慌てて走り回っている */
  private panicking(now: number): boolean {
    return this.job?.due === 'late' && this.pose === 'still' && (now + this.seat * 900) % PANIC_EVERY < PANIC_MS;
  }

  /** 次に行くところ。行ったり来たりする持ち場では、反対の端。着いていれば null */
  private nextStep({ kind, x, y }: Job, now: number): Point | null {
    if (this.panicking(now)) return { x: x + (this.x > x ? -PANIC_RUN : PANIC_RUN), y };
    const wide = this.pose === 'still' ? PACE[kind] : undefined;
    const pace = wide && this.mini ? wide / 2 : wide; // 小さい Claude は、道具も動く幅も小さい
    const to = pace ? { x: x + (this.x > x ? -pace : pace), y: kind === 'review' ? y + 3 : y } : { x: kind === 'review' ? x - (PACE.review ?? 0) / (this.mini ? 2 : 1) : x, y };
    return to.x === this.x && to.y === this.y ? null : to;
  }

  /** その場で着替える：試着室のカーテンが下り、中でごそごそして、開くと新しい服で跳ねる。before は着替える前のテクスチャ。笑顔のテクスチャはシーンが用意しておく */
  changeClothes(before: string): void {
    this.stopChanging();
    this.changing = { at: performance.now(), before, curtain: this.scene.add.graphics() };
  }

  private stopChanging(): void {
    this.changing?.curtain.destroy();
    this.changing = null;
  }

  /** 着替えの1コマ。終わったら false */
  private drawChange(now: number): boolean {
    if (!this.changing) return false;
    const { at, curtain } = this.changing;
    const t = now - at;
    if (t >= CHANGE.end) {
      this.stopChanging();
      return false;
    }
    const inside = t >= CHANGE.closed && t < CHANGE.open;
    // 中では足踏みし、着替え終わったら2回跳ねる
    const lift = t < CHANGE.done ? 0 : Math.round(Math.abs(Math.sin(((t - CHANGE.done) / (CHANGE.end - CHANGE.done)) * 2 * Math.PI)) * 5);
    this.draw(now, lift, inside ? Math.floor(now / 110) % 2 : -1);

    const wide = this.mini ? 18 : 24;
    const tall = Math.ceil(this.height) + 3;
    const left = Math.round(this.x) - wide / 2;
    const top = Math.round(this.y) - tall - 1;
    curtain.clear().setDepth(101 + this.y);
    const shut = t < CHANGE.closed ? t / CHANGE.closed : t < CHANGE.open ? 1 : Math.max(0, 1 - (t - CHANGE.open) / (CHANGE.done - CHANGE.open));
    if (shut > 0) {
      const sway = inside ? Math.floor(now / 110) % 2 : 0;
      const length = Math.round(tall * shut);
      const [light, dark] = this.outfit.startsWith('jira') ? ['#4c9aff', '#3a7bd5'] : ['#e0705a', '#c2543f'];
      for (let x = 0; x < wide; x += 3) {
        const fold = (x / 3 + sway) % 2;
        fillRect(curtain, left + x, top, 3, length - fold, fold ? dark : light);
      }
      fillRect(curtain, left - 2, top - 2, wide + 4, 2, '#e8ecf8'); // カーテンレール
    } else {
      // 新しい服のきらめき
      const p = (t - CHANGE.done) / (CHANGE.end - CHANGE.done);
      for (const [i, [dx, dy]] of [[-13, -16], [12, -20], [-11, -4], [13, -7]].entries()) {
        const size = Math.floor(now / 120 + i) % 2 ? 2 : 0;
        const x = this.x + dx * (1 + p * 0.3);
        fillRect(curtain, x - size, this.y + dy, size * 2 + 1, 1, '#ffffff', 1 - p);
        fillRect(curtain, x, this.y + dy - size, 1, size * 2 + 1, '#ffffff', 1 - p);
      }
    }
    return true;
  }

  /** 手が空いていて、話しかけられる */
  get canChat(): boolean {
    return !this.job && !this.held && !this.leaving && !this.hurrying && !this.meet && this.idle;
  }

  /** 仕事の動きも、利用者を待つ仕草もしていない */
  private get idle(): boolean {
    return this.pose === 'still' && this.fx.act === 'idle' && !this.fx.highlight;
  }

  get meeting(): boolean {
    return this.meet !== null && this.idle;
  }

  /** 会話の場所に着いた */
  get met(): boolean {
    return this.meet !== null && this.x === this.meet.x && this.y === this.meet.y;
  }

  /** 会話のために (x, y) へ行き、着いたら相手のほうを向く */
  meetAt(x: number, y: number, faceLeft: boolean): void {
    this.stopWalking();
    this.meet = { x, y, faceLeft, speech: null };
  }

  say(speech: Speech): void {
    if (this.meet) this.meet.speech = speech;
  }

  /** 会話をやめて、また歩き出す */
  endMeeting(): void {
    if (!this.meet) return;
    this.meet = null;
    this.target = null;
    this.restUntil = 0;
    for (const m of this.marks) m.destroy();
    this.marks = [];
  }

  /** 口元から相手のほうへ、点を1つずつ出す */
  private drawSpeech(now: number, x0: number, y0: number): void {
    const talking = this.meet?.speech === 'talk';
    if (talking && !this.marks.length) this.marks = [0, 1, 2].map(() => this.scene.add.rectangle(0, 0, 2, 2, 0xffffff).setOrigin(0, 0));
    const shown = Math.floor(now / 220) % 4;
    const dir = this.meet?.faceLeft ? -1 : 1;
    for (const [i, m] of this.marks.entries()) {
      m.setVisible(talking && !this.greeting && i < shown);
      m.setPosition(x0 + dir * (10 + i * 3) - 1, y0 - this.height + 5 - i);
      m.setDepth(101 + this.y);
    }
  }

  resetFx(): void {
    Object.assign(this.fx, createAgentFx());
  }

  /** 使っている家具の前（無ければ null） */
  private furnitureSpot(): { x: number; y: number } | null {
    const key = this.fx.highlight;
    if (!key || !this.room) return null;
    const [x, , w] = furnitureRect(this.room.width)[key];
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
    if (this.drawChange(now)) return;
    // カーソルが乗っているあいだは、その場で止まる。外れたら、続きから動く
    if (this.greeting) {
      this.draw(now, 0, -1);
      return;
    }
    const spot = this.furnitureSpot();
    if (this.leaving) {
      if (this.paidAt !== null && !this.target && now - this.paidAt >= PAY_MS) this.target = { x: this.x, y: this.y - PAY_AT };
    } else if (this.job) {
      if (!this.target && now >= this.restUntil) this.target = this.nextStep(this.job, now);
    } else if (this.entering) {
      // 中に着くまでは、ほかのことをしない
    } else if (this.pose === 'raise' || this.pose === 'ponder') this.stopWalking();
    else if (this.meet) this.target = this.met ? null : { x: this.meet.x, y: this.meet.y };
    else if (spot) this.target = spot.x === this.x && spot.y === this.y ? null : spot;
    else if (!this.target && now >= this.restUntil) {
      const area = this.walkArea;
      if (this.route) {
        this.path = this.route({ x: this.x, y: this.y });
        this.target = this.path.shift() ?? null;
      } else this.target = { x: area.x + Math.random() * area.width, y: area.y + Math.random() * area.height };
    }
    let lift = 0;
    let step = -1;
    if (this.target) {
      const dx = this.target.x - this.x;
      const dy = this.target.y - this.y;
      const len = Math.hypot(dx, dy);
      const hurry = !!spot || this.hurrying || this.panicking(now);
      const move = (hurry ? HURRY_SPEED : this.job?.due ? RUSH_SPEED : WALK_SPEED) * dt;
      if (Math.abs(dx) > 1) this.body.setFlipX(dx < 0); // 元の絵は右を見ている
      if (len <= move) {
        this.x = this.target.x;
        this.y = this.target.y;
        this.target = this.path.shift() ?? null;
        if (!this.target) this.entering = false;
        this.hurrying = this.entering || (this.leaving && !!this.target);
        if (this.leaving && !this.target) {
          this.gone = !this.paying || this.paidAt !== null;
          if (!this.gone) this.paidAt = now;
        }
        if (!this.target) this.restUntil = this.job?.due ? now + (this.panicking(now) ? 0 : REST_MIN / 2) : now + REST_MIN + Math.random() * (REST_MAX - REST_MIN);
      } else {
        this.x += (dx / len) * move;
        this.y += (dy / len) * move;
        step = Math.floor(now / (hurry ? 90 : 170)) % 2;
        lift = step;
      }
    } else if (this.directing) {
      this.body.setFlipX(false); // 工場は右にある
      const command = commandAt(now, this.seat);
      if (command === 'point') lift = batonAt(now) === 2 ? 1 : 0; // 指示棒に合わせて伸び上がる
      else if (command === 'call') lift = now % 1_600 < 900 ? Math.floor(now / 110) % 2 : 0; // 声を張る
      else lift = now % 1_300 < 180 ? -1 : 0; // 確かめてうなずく
    } else if (this.leaving) lift = Math.round(Math.abs(Math.sin(now / 130)) * 4); // うれしくて跳ねる
    else if (this.job && this.pose === 'still') {
      const { kind, x } = this.job;
      const fast = this.rushing;
      if (kind === 'review') {
        this.body.setFlipX(this.x > x); // 製品のほうを向いて、うなずく
        lift = now % (fast ? 450 : 900) < 160 ? -1 : 0;
      } else if (kind === 'doing') {
        this.body.setFlipX(false); // 道具は右にある
        lift = stamp(now, this.seat, fast).lift;
      }
    } else if (this.meet) {
      this.body.setFlipX(this.meet.faceLeft);
      const { speech } = this.meet;
      if (speech === 'laugh') lift = Math.floor(now / 110) % 2 ? 2 : 0;
      else if (speech === 'talk') lift = Math.floor(now / 160) % 2;
      else if (speech === 'listen') lift = now % 1_100 < 160 ? -1 : 0; // うなずく
    } else if (this.pose === 'raise' || this.pose === 'hop') {
      const t = (now + this.seat * 170) % HOP_EVERY;
      lift = t < HOP_DUR ? Math.round(Math.sin((t / HOP_DUR) * Math.PI) * HOP_HEIGHT) : 0;
    } else if (this.pose === 'ponder') lift = Math.floor(now / 600) % 2;

    this.draw(now, lift, step);
  }

  /** いまの位置に描く。lift は跳ねている高さ、step は上げている足（0・1、立っていれば -1） */
  private draw(now: number, lift: number, step: number): void {
    this.dress(now);

    const x0 = Math.round(this.x);
    // ゴーストは足踏みも跳ねもせず、ゆっくり上下に漂う
    const y0 = Math.round(this.y) - (this.ghost ? GHOST_FLOAT + Math.round(Math.sin(now / 520 + this.seat) * 1.5) : lift);
    this.body.setPosition(x0 - 6, y0 - this.body.height);
    const [hip, footL, footR] = this.feet;
    hip.setPosition(x0 - 3, y0);
    if (this.ghost) {
      const sway = Math.floor(now / 380 + this.seat) % 2;
      footL.setSize(2, 1).setPosition(x0 - 3 + sway, y0 + 1);
      footR.setSize(2, 1).setPosition(x0 + sway, y0 + 1);
    } else {
      // 歩いているあいだは片足ずつ上げる
      footL.setSize(2, 1).setPosition(x0 - 3, y0 + (step === 0 ? 0 : 1));
      footR.setSize(2, 1).setPosition(x0 + 1, y0 + (step === 1 ? 0 : 1));
    }
    this.grow(SIZE * this.pop(now), x0, y0);
    for (const o of this.parts()) o.setDepth(100 + this.y);
    if (this.meet) this.drawSpeech(now, x0, y0);
  }

  /** つまみ上げられているあいだ：伸ばした足を交互にバタバタさせる。どの部屋よりも手前に描く */
  private dangle(now: number): void {
    const kick = Math.floor(now / 80) % 2;
    const x0 = Math.round(this.x);
    const y0 = Math.round(this.y);
    this.body.setPosition(x0 - 6, y0 - this.body.height);
    const [hip, footL, footR] = this.feet;
    hip.setPosition(x0 - 3, y0);
    // 蹴り出した足は外へ短く、もう片方は下へ長く
    footL.setSize(2, kick ? 2 : 4).setPosition(x0 - (kick ? 5 : 3), y0 + 1);
    footR.setSize(2, kick ? 4 : 2).setPosition(x0 + (kick ? 1 : 3), y0 + 1);
    this.grow(SIZE, x0, y0);
    for (const o of this.parts()) o.setDepth(100_000);
  }

  /** 部屋が動いた・広さが変わった（部署の増減や並び替え）→ 部屋の中の位置を保って移し、範囲に収める */
  setWalkArea(area: Box, room?: { x: number; y: number; width: number }): void {
    this.endMeeting();
    const x = this.x + area.x - this.walkArea.x;
    const y = this.y + area.y - this.walkArea.y;
    this.walkArea = area;
    this.room = room;
    this.target = null;
    // 入口の外にいるあいだは収めない（シーンが enter で道順を決め直す）
    this.x = this.entering ? x : Math.min(Math.max(x, area.x), area.x + area.width);
    this.y = this.entering ? y : Math.min(Math.max(y, area.y), area.y + area.height);
  }

  /** 歩く範囲だけを変える。もう歩いていれば今いる場所から歩いて移り、登場する前か jump なら範囲の中から始める（landed で置かれたなら、そこから歩く） */
  roam(area: Box, route: Route, jump = false): void {
    this.endMeeting();
    this.walkArea = area;
    this.route = route;
    if (jump || this.lastNow === 0) {
      this.x = area.x + Math.random() * area.width;
      this.y = area.y + Math.random() * area.height;
    }
    this.stopWalking();
    this.restUntil = 0;
  }

  get isEntering(): boolean {
    return this.entering;
  }

  /** 行き先と、残りの道順を捨てる（次に歩き出すとき、いまの位置から決め直す） */
  private stopWalking(): void {
    this.target = null;
    this.path = [];
  }

  private parts() {
    return [this.body, ...this.feet];
  }

  destroy(): void {
    this.stopChanging();
    for (const o of [...this.parts(), ...this.marks]) o.destroy();
  }
}
