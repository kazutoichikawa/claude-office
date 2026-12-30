import { createContext, useContext, useEffect, useMemo, useReducer, useRef, useState, type Dispatch, type ReactNode } from 'react';
import type { CompanyDataSource } from '@/services/dataSource';
import type { OfficeScene } from '@/game/scenes/OfficeScene';
import type { Department, Product, Session, Task } from '@/domain/types';
import type { FlowRun } from '@/domain/flow';
import type { TicketList } from '@/domain/ticket';
import type { LatestRuns } from '@/domain/latestRun';
import type { UnreadMap } from '@/domain/unread';
import { loadOfficeHeight, saveOfficeHeight } from '@/app/officeHeight';
import { reducer, initialState, type Action, type AppState } from '@/app/store';
import { computeWorld, type WorldLayout } from '@/game/world/officeLayout';
import { computeFactory, tierCounts, type JobKind } from '@/game/world/factoryLayout';
import { factoryCrew, taskOnlyIds } from '@/domain/taskWork';
import { shownTasks, TASK_STATUSES } from '@/domain/taskPlan';
import { parentStation, placeOf, shownFamily, tierOf, type TicketFamily } from '@/domain/ticketFamily';
import { makeActions, makeEventHandlers, type Actions } from '@/app/actions';

interface AppValue {
  state: AppState;
  dispatch: Dispatch<Action>;
  actions: Actions;
  scene: OfficeScene | null;
  setScene: (scene: OfficeScene | null) => void;
}

const AppContext = createContext<AppValue | null>(null);

export function AppProvider(props: {
  data: { departments: Department[]; sessions: Session[]; products: Product[] };
  source: CompanyDataSource;
  fallback: boolean;
  children: ReactNode;
}) {
  const { data, source, fallback, children } = props;
  const [state, dispatch] = useReducer(reducer, undefined, () => ({ ...initialState(data), officeHeight: loadOfficeHeight() }));
  const { officeHeight } = state;
  useEffect(() => saveOfficeHeight(officeHeight), [officeHeight]);
  const stateRef = useRef(state);
  stateRef.current = state;
  const [scene, setScene] = useState<OfficeScene | null>(null);

  const actions = useMemo(
    () => makeActions(source, () => stateRef.current, dispatch, fallback),
    [source, fallback],
  );

  // 起動時：モック表示の知らせと、各部署のフローの矢印
  useEffect(() => {
    if (fallback) actions.toast('DBに接続できないため、モックデータで表示しています');
    for (const d of stateRef.current.departments) void actions.loadFlowEdges(d.id);
  }, [actions, fallback]);

  // フックで変わったセッションの状態などを、サーバーからリアルタイムに受け取る
  useEffect(() => {
    if (fallback) return;
    const h = makeEventHandlers(() => stateRef.current, dispatch);
    const events = new EventSource('/api/events');
    const parse = <T,>(ev: Event) => JSON.parse((ev as MessageEvent<string>).data) as T;
    events.addEventListener('session-linked', (ev) => h.sessionLinked(parse<{ session: Session }>(ev).session));
    events.addEventListener('session-added', (ev) => h.sessionAdded(parse<{ session: Session }>(ev).session));
    events.addEventListener('session-updated', (ev) => h.sessionUpdated(parse<{ session: Session }>(ev).session));
    events.addEventListener('session-removed', (ev) => {
      const { sessionId, title } = parse<{ sessionId: string; title?: string }>(ev);
      h.sessionRemoved(sessionId, title);
    });
    events.addEventListener('session-status', (ev) => h.sessionStatus(parse(ev)));
    events.addEventListener('unread', (ev) => h.unread(parse<{ unread: UnreadMap }>(ev).unread));
    events.addEventListener('latest-runs', (ev) => h.latestRuns(parse<{ runs: LatestRuns }>(ev).runs));
    events.addEventListener('task-changed', (ev) => h.taskChanged(parse<{ task: Task }>(ev).task));
    events.addEventListener('task-updated', (ev) => h.taskUpdated(parse<{ task: Task }>(ev).task));
    events.addEventListener('tickets', (ev) => h.ticketsFetched(parse<TicketList>(ev)));
    events.addEventListener('flow-run', (ev) => h.flowRun(parse<{ run: FlowRun }>(ev).run));
    return () => events.close();
  }, [fallback]);

  // オフィスを開いた・戻ってきたときと、開いているあいだは1分ごとに、Claude Desktop の一覧との差分を読む
  useEffect(() => {
    if (fallback) return;
    let last = 0;
    // opened=オフィスを開いた（画面が見えるようになった）。Desktop で消えたセッションを外すのは、このときだけ
    const run = (opened: boolean) => {
      if (document.hidden || (!opened && Date.now() - last < 5_000)) return;
      void actions.syncSessions(last === 0, opened);
      last = Date.now();
    };
    const sync = () => run(false);
    const open = () => run(true);
    open();
    const timer = window.setInterval(sync, 60_000);
    document.addEventListener('visibilitychange', open);
    window.addEventListener('focus', sync);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', open);
      window.removeEventListener('focus', sync);
    };
  }, [actions, fallback]);

  const value = useMemo(() => ({ state, dispatch, actions, scene, setScene }), [state, actions, scene]);
  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

/** 部署の並び・枠の大きさ・部署ごとの人数から決まる部屋の配置（それが変わったときだけ計算し直す） */
export function useWorld(): WorldLayout {
  const { departments, sessions, tasks, floorCols, floorSize, officeHeight } = useApp().state;
  const people = departments.map((d) => sessions.filter((s) => s.departmentId === d.id).length).join();
  const waiting = sessions.filter((s) => s.departmentId === null).length - taskOnlyIds(tasks, sessions).size;
  const fixed = officeHeight !== null;
  const ratio = floorSize.width ? floorSize.height / floorSize.width : 0;
  return useMemo(() => computeWorld(departments, floorCols, people ? people.split(',').map(Number) : [], waiting, ratio, fixed), [departments, floorCols, people, waiting, ratio, fixed]);
}

/** 工場に出すタスクと親子。一覧の絞り込みで隠したチケットは、工場にも出さない */
export function useFactoryTasks(): { shown: Task[] | null; family: TicketFamily } {
  const { tasks, hiddenStatuses } = useApp().state;
  return useMemo(() => {
    const shown = tasks && shownTasks(tasks, hiddenStatuses);
    return { shown, family: shownFamily(tasks, shown) };
  }, [tasks, hiddenStatuses]);
}

/** いまフロアに見せる配置。セッションのタブでは部署の部屋、タスクのタブでは工場 */
export function useFloorWorld(): WorldLayout {
  const office = useWorld();
  const { view, sessions, floorSize, officeHeight } = useApp().state;
  const { shown, family } = useFactoryTasks();
  const crew = [
    ...factoryCrew(shown, sessions).map(({ task }) => ({ kind: placeOf(task.ticket?.level, task.status as JobKind), level: task.ticket?.level })),
    ...family.parents.map((p) => ({ kind: placeOf(p.level, parentStation(p)), level: p.level })),
  ];
  const watchers = crew.filter((c) => c.kind === 'lounge').length;
  // 中身が同じなら配置を計算し直さないよう、文字にして比べる
  const crowd = JSON.stringify(TASK_STATUSES.map((kind) => tierCounts(crew.filter((c) => c.kind === kind).map((c) => tierOf(c.level)))));
  const fixed = officeHeight !== null;
  const ratio = floorSize.width ? floorSize.height / floorSize.width : 0;
  const factory = useMemo(() => computeFactory(ratio, fixed, JSON.parse(crowd), watchers), [ratio, fixed, crowd, watchers]);
  return view === 'tasks' ? factory : office;
}

export function useApp(): AppValue {
  const v = useContext(AppContext);
  if (!v) throw new Error('useApp は AppProvider の中で使います');
  return v;
}
