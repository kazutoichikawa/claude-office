import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type { OfficeScene } from '@/game/scenes/OfficeScene';
import { LOBBY_ID, type WorldLayout } from '@/game/world/officeLayout';
import { Director, type DirectorView } from '@/services/Director';
import { agentStateOf, sessionKindOf } from '@/domain/sessionState';
import type { Department, Scenario, Session } from '@/domain/types';
import { bus } from '@/core/EventBus';
import { useApp, useWorld } from '@/app/AppContext';
import { agentIdOf } from '@/app/ids';

/** Director の吹き出しを書き込む先（OverlayLayer が ref で公開する） */
export type EmoteTarget = Pick<DirectorView, 'emote'>;

/**
 * ストアの変化を Phaser のフロアへ送る（差分だけ）。
 * - departments が変わる → scene.setWorld（新しく増えた部署があれば、その部屋へ視点を動かす）
 * - sessions が増える・減る → scene.addAgent / removeAgent
 * - セッションが変わる → 名前・見た目（種類）・状態（Director）
 * - flowEdges・runningSessions → フロアの矢印
 * あわせて、Claude のクリック（bus の agent:click）で Claude のメニューを開く。
 */
export function useOfficeScene(scene: OfficeScene | null, scenarios: Scenario[], emoteTarget: RefObject<EmoteTarget | null>): void {
  const { state, dispatch } = useApp();
  const { departments, sessions, flowEdges, runningSessions } = state;
  const world = useWorld();

  // フロアは最初の描画のときの部署で作られる（Area）。そこからの差分を送る
  const initialDepartments = useRef(departments).current;
  const sentWorld = useRef<WorldLayout | null>(null);
  const prev = useRef<{ departments: Department[]; sessions: Map<string, Session> }>({
    departments: initialDepartments,
    sessions: new Map(),
  });
  const [director, setDirector] = useState<Director | null>(null);

  // scene ができたら Director を作り、Claude のクリックを受ける
  // biome-ignore lint/correctness/useExhaustiveDependencies: scene ができたときだけ Director を作り直す（scenarios・emoteTarget は起動時に一度渡すだけ、dispatch は変わらない）
  useEffect(() => {
    if (!scene) return;
    // 新しい scene には誰も座っていない：全セッションを着席させ直す
    prev.current = { departments: initialDepartments, sessions: new Map() };
    sentWorld.current = null;
    const d = new Director(scene, new Map(scenarios.map((s) => [s.id, s])), {
      emote: (a, e, variant) => emoteTarget.current?.emote(a, e, variant),
      request: (zoneId, text) => dispatch({ type: 'request/set', zoneId, text }),
    });
    setDirector(d);
    // Claude をクリック → Claude のメニュー（作業を確認する）
    const off = bus.on('agent:click', ({ agentId }) => dispatch({ type: 'dialog/open', dialog: { kind: 'agentMenu', agentId } }));
    return () => {
      off();
      setDirector(null);
    };
    // scenarios・emoteTarget は起動時に一度渡すだけ
  }, [scene]);

  // 部署・セッション → フロアの部屋と Claude
  useEffect(() => {
    if (!scene || !director) return;
    const p = prev.current;

    if (sentWorld.current !== world) {
      sentWorld.current = world;
      scene.setWorld(world); // 無くなった部署の Claude はここで外れる
    }
    if (p.departments !== departments) {
      const known = new Set(p.departments.map((d) => d.id));
      const added = departments.find((d) => !known.has(d.id));
      if (added) scene.scrollToZone(added.id);
    }

    const next = new Map(sessions.map((s) => [s.id, s]));
    for (const id of p.sessions.keys()) if (!next.has(id)) scene.removeAgent(agentIdOf(id));
    // セッション → 部署の部屋を歩く Claude（名前と体の色はセッションに保存したもの）。部署が無ければ部屋の外の通路を歩く
    const placed = new Set<string>();
    for (const s of sessions) {
      const before = p.sessions.get(s.id);
      if (before && before.departmentId === s.departmentId) continue;
      if (before) scene.removeAgent(agentIdOf(s.id)); // 通路や別の部署から移る
      placed.add(s.id);
      const a = scene.addAgent({ id: agentIdOf(s.id), name: s.title, color: s.color, zoneId: s.departmentId ?? LOBBY_ID, sessionId: s.id });
      if (!a) dispatch({ type: 'toast/show', text: `「${s.title}」は満席のため部署に入れませんでした` });
    }
    // Claude の名前・見た目・状態をセッションに合わせる（未紐づけ=❗、あとはフックで届いた状態）
    for (const s of sessions) {
      if (p.sessions.get(s.id) === s) continue;
      const a = scene.agents.get(agentIdOf(s.id));
      if (!a) continue;
      a.name = s.title;
      scene.setAgentKind(a, sessionKindOf(s)); // Claude Code=サングラス＋ヘッドホン、Cowork=作業着、スケジュール=ロボット
      director.setState(a, agentStateOf(s), placed.has(s.id));
    }

    // 部署に入れた Claude が見えるところへ（ドラッグで入れたときは、もう見えている）
    const moved = sessions.find((s) => {
      const before = p.sessions.get(s.id);
      return s.departmentId && before && before.departmentId !== s.departmentId;
    });
    if (moved?.departmentId && !scene.dropped) scene.scrollToZone(moved.departmentId);

    prev.current = { departments, sessions: next };
  }, [scene, director, departments, sessions, world, dispatch]);

  // フローの矢印（実行中の工程の矢印は光らせる）
  useEffect(() => {
    if (!scene) return;
    const running = new Set(runningSessions);
    scene.setFlowLinks(
      Object.values(flowEdges)
        .flat()
        .map((e) => ({ from: agentIdOf(e.from), to: agentIdOf(e.to), active: running.has(e.to) })),
    );
  }, [scene, flowEdges, runningSessions]);
}

/** Claude の着席・退席（bus の agent:added / agent:removed）で増える番号。座席の並びを読み直すきっかけ */
export function useAgentsVersion(scene: OfficeScene | null): number {
  const [version, setVersion] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: scene が変わったら購読と番号を取り直す
  useEffect(() => {
    const bump = () => setVersion((v) => v + 1);
    const offAdded = bus.on('agent:added', bump);
    const offRemoved = bus.on('agent:removed', bump);
    bump(); // 購読より前に着席した分も拾う
    return () => {
      offAdded();
      offRemoved();
    };
  }, [scene]);
  return version;
}

export interface SeatedAgent {
  id: string;
  name: string;
  sessionId?: string;
}

/**
 * 部署ごとの Claude を座席順に並べたもの（部署のモーダルの一覧用）と、稼働中の Claude の人数。
 * 座席番号は scene が持つので、着席・退席のたびに読み直す。名前はセッションのものを使う。
 */
export function useSeatOrder(): { byZone: Record<string, SeatedAgent[]>; activeCount: number } {
  const { scene, state } = useApp();
  const version = useAgentsVersion(scene);
  const { sessions } = state;
  // biome-ignore lint/correctness/useExhaustiveDependencies: version は scene.agents が変わったことの合図
  return useMemo(() => {
    const byZone: Record<string, SeatedAgent[]> = {};
    if (!scene) return { byZone, activeCount: 0 };
    const titles = new Map(sessions.map((s) => [s.id, s.title]));
    const agents = [...scene.agents.values()].sort((a, b) => a.seat - b.seat);
    for (const a of agents) {
      const list = byZone[a.zoneId] ?? [];
      byZone[a.zoneId] = list;
      list.push({
        id: a.id,
        name: (a.sessionId && titles.get(a.sessionId)) || a.name,
        ...(a.sessionId ? { sessionId: a.sessionId } : {}),
      });
    }
    return { byZone, activeCount: scene.agents.size };
    // version は scene.agents が変わったことの合図
  }, [scene, version, sessions]);
}
