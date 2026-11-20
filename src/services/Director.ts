import type { AgentState, FurnitureKey, Scenario } from '../domain/types';
import type { Agent, Pose } from '../game/objects/Agent';
import type { OfficeScene } from '../game/scenes/OfficeScene';
import { ACT_FURNITURE } from '../game/world/officeLayout';
import { isOffline, STATE_LOOK } from '../domain/sessionState';
import { settings } from '../core/settings';

/** Director が UI に伝える内容 */
export interface DirectorView {
  /** 絵文字の吹き出し。alert=注意をひく見た目（セッション未作成の ❗） */
  emote(agent: Agent, emoji: string | null, variant?: 'alert'): void;
  prompt(agent: Agent, key: FurnitureKey | null): void;
  request(zoneId: string, text: string): void;
}

/** 状態ごとの仕草（処理中は台本のタイピングなどで動く） */
const POSE: Record<AgentState, Pose> = {
  processing: 'still',
  awaiting_approval: 'raise',
  awaiting_input: 'ponder',
  idle: 'still',
  unlinked: 'still',
  offline: 'typing',
};

/**
 * Claude ごとの状態に合わせて動かす。
 * - 処理中：部署の台本（調べる・書く・確認する…）を繰り返す
 * - 承認待ち=🙋 手を振る、回答待ち=❓ 考える、待機中=☕
 * - セッション未紐づけ：赤い ❗ で紐づけを促し、静止する
 * - 紐づけ済みで Claude Code と未連携：吹き出しなしで、画面をつけたままずっとタイピング
 */
export class Director {
  private states = new Map<string, AgentState>();
  /** Claude ごとの台本の実行番号。変わったら古い台本は止まる */
  private runs = new Map<string, number>();

  constructor(
    private readonly scene: OfficeScene,
    private readonly scenarios: Map<string, Scenario>,
    private readonly view: DirectorView,
  ) {}

  stateOf(agentId: string): AgentState {
    return this.states.get(agentId) ?? 'unlinked';
  }

  /** Claude の状態を変える（同じ状態なら何もしない。force で最初からやり直す） */
  setState(a: Agent, state: AgentState, force = false): void {
    if (!force && this.states.get(a.id) === state) return;
    this.states.set(a.id, state);
    const run = (this.runs.get(a.id) ?? 0) + 1;
    this.runs.set(a.id, run);

    a.resetFx();
    a.pose = POSE[state];
    this.view.prompt(a, null);
    if (state === 'processing') {
      this.view.emote(a, null);
      void this.loop(a, run);
    } else if (state === 'unlinked') {
      this.view.emote(a, STATE_LOOK.unlinked.emoji, 'alert');
    } else if (isOffline(state)) {
      a.fx.screen = true;
      this.view.emote(a, null);
    } else {
      this.view.emote(a, STATE_LOOK[state].emoji);
    }
  }

  private alive(a: Agent, run: number): boolean {
    return this.runs.get(a.id) === run && this.scene.agents.has(a.id);
  }

  private async loop(a: Agent, run: number): Promise<void> {
    const zone = this.scene.zone(a.zoneId);
    const sc = zone && this.scenarios.get(zone.dept.scenarioId);
    if (!zone || !sc) return;
    await this.sleep(a.seat * 400);
    while (this.alive(a, run)) {
      if (!(await this.runScenario(a, sc, run))) return;
      await this.sleep(1200);
    }
  }

  private async runScenario(a: Agent, sc: Scenario, run: number): Promise<boolean> {
    const { fx } = a;
    a.resetFx();
    this.view.request(a.zoneId, sc.request);
    for (const s of sc.steps) {
      if (!this.alive(a, run)) return false;
      this.view.emote(a, null);
      await this.sleep(300);
      if (!this.alive(a, run)) return false;

      fx.act = s.act;
      fx.highlight = ACT_FURNITURE[s.act] ?? null;
      this.view.prompt(a, fx.highlight);
      a.typing = s.act === 'type' || s.act === 'error';
      fx.screen = a.typing;
      fx.err = s.act === 'error';
      if (s.act === 'check') {
        fx.boardT0 = performance.now();
        fx.boardDur = s.dur / settings.speed;
      }
      this.view.emote(a, s.emoji);

      await this.sleep(s.dur);
      if (!this.alive(a, run)) return false;

      if (s.act === 'check') fx.boardTicks = 3;
      fx.highlight = null;
      fx.act = 'idle';
      fx.screen = false;
      a.typing = false;
      this.view.prompt(a, null);
    }
    this.view.emote(a, '✨');
    return true;
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((r) => setTimeout(r, ms / settings.speed));
  }
}
