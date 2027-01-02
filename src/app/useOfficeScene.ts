import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type { Agent } from '@/game/objects/Agent';
import type { OfficeScene } from '@/game/scenes/OfficeScene';
import { LOBBY_ID, type WorldLayout } from '@/game/world/officeLayout';
import { FACTORY_ID } from '@/game/world/factoryLayout';
import { factoryCrew, targetKind, taskOnlyIds, type CrewTask } from '@/domain/taskWork';
import { Director, type DirectorView } from '@/services/Director';
import { agentStateOf, sessionKindOf } from '@/domain/sessionState';
import type { Department, Scenario, TicketLevel, TicketParent } from '@/domain/types';
import { bus } from '@/core/EventBus';
import { useApp, useFactoryTasks, useFloorWorld } from '@/app/AppContext';
import { claudeColorOf } from '@/domain/rules';
import { agentIdOf, crewIdOf, parentIdOf } from '@/app/ids';
import { crewPlace } from '@/domain/ticketFamily';
import { botTexKey, JIRA_BLUE, type Mark } from '@/game/world/sprites';
import { useToday } from '@/app/useToday';
import { inSessionOrder } from '@/domain/sessionOrder';
import { boardOrder, dueOf } from '@/domain/taskPlan';

/** Director の吹き出しを書き込む先（OverlayLayer が ref で公開する） */
export type EmoteTarget = Pick<DirectorView, 'emote'>;

/** フロアにいる Claude の受け持ちと居場所。オフィスでは session だけ、工場では task も付く。parent は、一覧に無い（自分の担当でない）親のチケット */
type Placed = Partial<CrewTask> & { parent?: TicketParent; zoneId: string };

/** Jira の階層のしるし：エピック=王冠、サブタスク=小さい体。タスクには付けない */
const MARK: Partial<Record<TicketLevel, Mark>> = { epic: 'crown', subtask: 'mini' };

/**
 * ストアの変化を Phaser のフロアへ送る（差分だけ）。
 * - departments が変わる → scene.setWorld（新しく増えた部署があれば、その部屋へ視点を動かす）
 * - sessions が増える・減る → scene.addAgent / removeAgent（削除されたなら、walkOut で出口から歩いて出ていく）
 * - セッションが変わる → 名前・見た目（種類）・状態（Director）
 * - タスクのタブでは、部屋の代わりに工場。完了していないタスクの Claude が、ステータスの持ち場にいる（一覧の絞り込みで隠したものは出さない）
 * あわせて、工場の Claude のクリック（bus の agent:click）で、受け持つタスクを開く。
 */
export function useOfficeScene(scene: OfficeScene | null, scenarios: Scenario[], emoteTarget: RefObject<EmoteTarget | null>): void {
  const { state, dispatch } = useApp();
  const { departments, sessions, tasks, movedTasks, latestRuns } = state;
  const world = useFloorWorld();
  const today = useToday();
  const { shown, family } = useFactoryTasks();
  const latest = useRef({ shown, family, sessions });
  latest.current = { shown, family, sessions };

  // フロアは最初の描画のときの部署で作られる（Area）。そこからの差分を送る
  const initialDepartments = useRef(departments).current;
  const sentWorld = useRef<WorldLayout | null>(null);
  /** here は、フロアにいる Claude（アバターの ID → 受け持ちと居場所） */
  const prev = useRef<{ departments: Department[]; here: Map<string, Placed> }>({ departments: initialDepartments, here: new Map() });
  const [director, setDirector] = useState<Director | null>(null);

  // scene ができたら Director を作り、Claude のクリックを受ける
  // biome-ignore lint/correctness/useExhaustiveDependencies: scene ができたときだけ Director を作り直す（scenarios・emoteTarget は起動時に一度渡すだけ、dispatch は変わらない）
  useEffect(() => {
    if (!scene) return;
    // 新しい scene には誰も座っていない：全セッションを着席させ直す
    prev.current = { departments: initialDepartments, here: new Map() };
    sentWorld.current = null;
    const d = new Director(scene, new Map(scenarios.map((s) => [s.id, s])), {
      emote: (a, e, variant) => emoteTarget.current?.emote(a, e, variant),
    });
    setDirector(d);
    // 工場の Claude をクリック → そのタスク。部署の Claude は、つまんで移すだけ（メニューは右クリックで開く）
    const off = bus.on('agent:click', ({ agentId }) => {
      if (!scene.world.stations) return;
      const parent = latest.current.family.parents.find((p) => parentIdOf(p) === agentId);
      if (parent) return void window.open(parent.url, '_blank', 'noopener');
      const task = factoryCrew(latest.current.shown, latest.current.sessions).find((c) => crewIdOf(c) === agentId)?.task;
      if (task) dispatch({ type: 'dialog/open', dialog: { kind: 'taskForm', taskId: task.id } });
    });
    return () => {
      off();
      setDirector(null);
    };
    // scenarios・emoteTarget は起動時に一度渡すだけ
  }, [scene]);

  // 部署・セッション → フロアの部屋と Claude
  useEffect(() => {
    if (!scene || !director) return;
    const inFactory = !!world.stations;
    const first = !sentWorld.current || !!sentWorld.current.stations !== inFactory;
    if (first) {
      // オフィスと工場は別の場所なので、いる人を入れ直す
      for (const id of [...scene.agents.keys()]) scene.removeAgent(id);
      prev.current = { ...prev.current, here: new Map() };
    }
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

    // セッション → 部署の部屋を歩く Claude（名前と体の色はセッションに保存したもの）。部署が無ければ部屋の外の通路を歩く。
    // 工場には、完了していないタスクと Jira のチケットの Claude（担当のセッションがまだ無くても出す）。タスクのための（部署の無い）Claude は、オフィスには出さない
    const taskOnly = taskOnlyIds(tasks, sessions);
    const here = new Map<string, Placed>(
      inFactory
        ? [
            ...factoryCrew(shown, sessions).map((c): [string, Placed] => [crewIdOf(c), { ...c, zoneId: FACTORY_ID }]),
            ...family.parents.map((parent): [string, Placed] => [parentIdOf(parent), { parent, zoneId: FACTORY_ID }]),
          ]
        : sessions.filter((s) => !taskOnly.has(s.id)).map((session) => [agentIdOf(session.id), { session, zoneId: session.departmentId ?? LOBBY_ID }]),
    );
    const finished = new Set(tasks?.flatMap((t) => (t.status === 'done' ? [crewIdOf({ task: t }), ...(t.sessionId ? [agentIdOf(t.sessionId)] : [])] : [])));
    /** タスク（オフィスではセッション）ごと削除された。一覧の絞り込みや、部署から外したことで見えなくなっただけなら false */
    const deleted = ({ session, task }: Placed) => (inFactory ? !!task && !!tasks && !movedTasks[task.id] && !tasks.some((t) => t.id === task.id) : !!session && !sessions.some((s) => s.id === session.id));
    /** セッションが始まる（消える）と、同じタスクの Claude が入れ替わる。前の人がいたところから続ける */
    const handover = new Map<string, Pick<Agent, 'x' | 'y' | 'job'>>();
    /** Jira に移したタスクの Claude の、着替える前の見た目（チケットの ID → テクスチャ） */
    const clothes = new Map<string, string>();
    for (const [id, { task }] of p.here) {
      const a = scene.agents.get(id);
      if (a && task && movedTasks[task.id]) clothes.set(movedTasks[task.id], botTexKey(a.color, a.outfit));
    }
    for (const [id, was] of p.here) {
      if (here.has(id)) continue;
      const a = scene.agents.get(id);
      if (a && was.task) handover.set(movedTasks[was.task.id] ?? was.task.id, { x: a.x, y: a.y, job: a.job });
      if (inFactory && finished.has(id)) scene.dismiss(id); // 出荷口から歩いて出ていく
      else if (a && deleted(was)) {
        director.setState(a, 'idle', true); // 吹き出しと台本を止める
        scene.walkOut(id);
      } else scene.removeAgent(id);
    }
    for (const [id, { session, task, parent, zoneId }] of here) {
      const before = p.here.get(id)?.zoneId;
      const placed = before !== zoneId;
      const name = session?.title ?? task?.title ?? parent?.title ?? '';
      if (placed) {
        if (before) scene.removeAgent(id); // 通路や別の部署から移る
        const added = scene.addAgent({ id, name, color: session?.color ?? (task && !task.ticket ? claudeColorOf(task.id) : JIRA_BLUE), zoneId, sessionId: session?.id, ghost: !!parent }, !first); // 部署には、入口から歩いて入る（ドラッグなら、落とした場所に現れる）
        if (!added) dispatch({ type: 'toast/show', text: `「${name}」は満席のため部署に入れませんでした` });
        const from = added && task && handover.get(task.id);
        if (from) Object.assign(added, from);
      }
      // 名前・見た目・状態を合わせる（未紐づけ=❗、あとはフックで届いた状態）
      const a = scene.agents.get(id);
      if (!a) continue;
      a.name = name;
      const ticket = task?.ticket ?? parent;
      const was = p.here.get(id)?.session;
      const worn = botTexKey(a.color, a.outfit);
      // Claude Code=サングラス＋ヘッドホン、Cowork=メガネ、スケジュール=ロボット（Cowork で動くならメガネも）。セッションがまだ無ければ、種別で始まるはずの種類
      scene.setAgentKind(a, session ? sessionKindOf(session) : task ? targetKind(task, undefined) : 'none', !!ticket, ticket && MARK[ticket.level], session && latestRuns[session.id]?.kind);
      // Jira に移したか、別の種類のセッションに付け替えたら、着替える
      const switched = !placed && !!was && was.url !== session?.url && worn !== botTexKey(a.color, a.outfit);
      const old = (task && clothes.get(task.id)) ?? (switched ? worn : undefined);
      if (old) scene.changeClothes(a, old);
      // 自分の担当でない親は始められず、エピックはセッションが無くてもよいので、❗ で呼ばない
      const agentState = agentStateOf(session);
      const calm = !!parent || (task?.ticket?.level === 'epic' && agentState === 'unlinked');
      director.setState(a, calm ? 'idle' : agentState, placed);
    }
    if (inFactory) {
      // 親子が近くに並ぶよう、一覧と同じ順にする
      const at = boardOrder(shown ?? []);
      scene.setCrew(
        [...here].sort(([, a], [, b]) => at(a) - at(b)).flatMap(([agentId, { task, parent, session }]) => {
          if (!task && !parent) return [];
          const place = crewPlace({ task, parent }, family);
          // 指揮するエピックは、期日が近くても慌てない（期日は一覧で見る）
          const due = task && place.kind !== 'lounge' ? dueOf(task, today) : null;
          return [{ agentId, ...place, busy: !!task && agentStateOf(session) === 'processing', due }];
        }),
        !first,
      );
      const idOf = new Map(family.parents.map((p) => [p.key, parentIdOf(p)]));
      for (const t of tasks ?? []) if (t.ticket) idOf.set(t.ticket.key, crewIdOf({ task: t, session: sessions.find((s) => s.id === t.sessionId) }));
      scene.setFamilyLinks(family.links.map((l) => ({ parent: idOf.get(l.parent) ?? '', child: idOf.get(l.child) ?? '', color: family.colors.get(l.root) ?? '#ffffff' })));
    }

    // 部署に入れた Claude が見えるところへ（ドラッグで入れたときは、もう見えている）
    const moved = [...here].find(([id, { session }]) => {
      const before = p.here.get(id)?.session;
      return session?.departmentId && before && before.departmentId !== session.departmentId;
    })?.[1].session;
    if (moved?.departmentId && !scene.dropped) scene.scrollToZone(moved.departmentId);

    // 落とした Claude が移り終えた
    const drop = scene.dropped;
    if (drop?.agentId && here.get(drop.agentId)?.zoneId !== p.here.get(drop.agentId)?.zoneId) scene.dropped = null;

    prev.current = { departments, here };
  }, [scene, director, departments, sessions, tasks, movedTasks, latestRuns, shown, family, world, today, dispatch]);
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
 * 部署ごとの Claude を一覧の順に並べたもの（並び替えた順。並び替えていなければ座席の順）と、稼働中の Claude の人数（セッションがまだ無いタスクの Claude は数えない）。
 * 座席番号は scene が持つので、着席・退席のたびに読み直す。名前はセッションのものを使う。
 */
export function useSeatOrder(): { byZone: Record<string, SeatedAgent[]>; activeCount: number } {
  const { scene, state } = useApp();
  const version = useAgentsVersion(scene);
  const { sessions, tasks } = state;
  // biome-ignore lint/correctness/useExhaustiveDependencies: version は scene.agents が変わったことの合図
  return useMemo(() => {
    const byZone: Record<string, SeatedAgent[]> = {};
    if (!scene) return { byZone, activeCount: 0 };
    const orders = new Map(sessions.map((s) => [s.id, s.sortOrder]));
    const ordered = () => Object.fromEntries(Object.entries(byZone).map(([zoneId, list]) => [zoneId, inSessionOrder(list, (a) => orders.get(a.sessionId ?? ''))]));
    const activeCount = [...scene.agents.values()].filter((a) => a.sessionId && !a.leaving).length;
    // 工場にいるあいだは、部署の席が無い。一覧（control + ] / [）のために、足した順に並べる
    if (scene.world.stations) {
      const taskOnly = taskOnlyIds(tasks, sessions);
      for (const s of sessions) {
        const zoneId = s.departmentId ?? LOBBY_ID;
        if (!taskOnly.has(s.id)) byZone[zoneId] = [...(byZone[zoneId] ?? []), { id: agentIdOf(s.id), name: s.title, sessionId: s.id }];
      }
      return { byZone: ordered(), activeCount };
    }
    const titles = new Map(sessions.map((s) => [s.id, s.title]));
    const agents = [...scene.agents.values()].filter((a) => !a.leaving).sort((a, b) => a.seat - b.seat);
    for (const a of agents) {
      const list = byZone[a.zoneId] ?? [];
      byZone[a.zoneId] = list;
      list.push({
        id: a.id,
        name: (a.sessionId && titles.get(a.sessionId)) || a.name,
        ...(a.sessionId ? { sessionId: a.sessionId } : {}),
      });
    }
    return { byZone: ordered(), activeCount };
    // version は scene.agents が変わったことの合図
  }, [scene, version, sessions, tasks]);
}
