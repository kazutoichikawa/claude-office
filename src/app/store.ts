import { floorColumns, splitHeights } from '@/domain/floorPlan';
import type { TicketList, TicketSync } from '@/domain/ticket';
import type { LatestRuns } from '@/domain/latestRun';
import type { UnreadMap } from '@/domain/unread';
import type { Department, LedgerKind, LedgerRow, NewSessionKind, Product, Session, Task } from '@/domain/types';
import type { FlowEdge, FlowRun } from '@/domain/flow';

/** 開いているモーダルの画面 */
export type DialogState =
  // 部署・Claude
  | { kind: 'createDepartment' }
  /** 部署の Claude プロジェクトを開く（未紐づけなら URL を貼ってもらう） */
  | { kind: 'departmentProject'; zoneId: string }
  /** agentId あり：Claude のメニューから（戻るでメニュー、紐づけたら続けてセッションの紐づけへ） */
  | { kind: 'projectForm'; zoneId: string; agentId?: string }
  | { kind: 'deleteDepartment'; zoneId: string }
  | { kind: 'agentMenu'; agentId: string }
  | { kind: 'renameAgent'; agentId: string }
  | { kind: 'deleteSession'; agentId: string }
  | { kind: 'addSession'; zoneId: string }
  | { kind: 'codeWaiting'; agentId: string; openUrl: string }
  | { kind: 'newChatUrl'; agentId: string; sessionKind: NewSessionKind; openUrl: string }
  | { kind: 'sessionUrl'; agentId: string }
  /** すでにあるセッションの URL を貼って、未紐づけの Claude に登録する（プロジェクトは開かない） */
  | { kind: 'linkUrl'; agentId: string }
  // プロダクト
  | { kind: 'productDetail'; productId: string }
  | { kind: 'productForm'; zoneId: string; productId?: string }
  | { kind: 'deleteProduct'; productId: string }
  | { kind: 'ledger'; ledger: LedgerKind; productId: string; focusRowId?: string }
  | { kind: 'ledgerRowForm'; ledger: LedgerKind; productId: string; rowId?: string }
  | { kind: 'deleteLedgerRow'; ledger: LedgerKind; productId: string; rowId: string }
  // フロー
  | { kind: 'flow'; zoneId: string }
  // タスク
  /** taskId なし：作成 */
  /** error は、開いたときに出しておくエラー */
  | { kind: 'taskForm'; taskId?: string; error?: string }
  | { kind: 'deleteTask'; taskId: string }
  /** 担当に、すでにあるセッションの URL を貼って登録する */
  | { kind: 'taskUrl'; taskId: string }
  /** チケット（Jira）のステータスを選ぶ */
  | { kind: 'moveTicket'; taskId: string }
  /** タスクを Jira に移す */
  | { kind: 'taskToTicket'; taskId: string }
  | { kind: 'ticketSettings' };

/** ダイアログを閉じたあとにフォーカスを戻す先（ID で持つ） */
export interface ReturnTarget {
  zoneId?: string;
  productId?: string;
  agentId?: string;
  /** 吹き出しから開いた（戻り先は名簿のボタンより吹き出しを先に探す） */
  bubble?: boolean;
}

export interface AppState {
  /** 開いているタブ。オフィスも切り替わる（tasks は工場） */
  view: View;
  departments: Department[];
  sessions: Session[];
  products: Product[];
  /** タスクと、Jira のチケット（ticket が付いたもの）。null はまだ読めていない */
  tasks: Task[] | null;
  /** 自分の担当ではない Jira のチケット。一覧で見るだけで、工場や担当には使わない */
  otherTickets: Task[];
  /** 「タスク」の絞り込みで隠している、Jira のステータスの名前。一覧と工場の両方に効く */
  hiddenStatuses: string[];
  /** チケットの取得の様子。null はまだ読めていない */
  ticketSync: TicketSync | null;
  flowEdges: Record<string, FlowEdge[]>;
  runningSessions: string[];
  requests: Record<string, string>;
  lastFlowRun: FlowRun | null;
  /** 開いている部署のモーダル。dialog はこの上に重なる */
  departmentId: string | null;
  dialog: DialogState | null;
  returnTo: ReturnTarget | null;
  bookshelf: { zoneId: string; anchor: { x: number; y: number } } | null;
  toast: { text: string; id: number } | null;
  /** フロアに入るカラムの数（枠の幅で決まる） */
  floorCols: number;
  /** ドラッグで決めたオフィスの高さ（px）。null は自動 */
  officeHeight: number | null;
  /** 画面の高さのうち、オフィスと一覧に使える分と、いまの一覧の高さ（px） */
  room: { free: number; list: number };
  /** フロアの枠の大きさ（px）。height は、officeHeight があればちょうどの高さ、無ければ下に余白を残さないために要る高さ */
  floorSize: { width: number; height: number };
  /** 連携セッションの一覧の高さ（px）。null は中身に合わせる */
  listHeight: number | null;
  /** まだ読んでいない返答（セッション ID → 返答の時刻など） */
  unread: UnreadMap;
  /** スケジュールのタスクの最新の回（セッション ID → URL） */
  latestRuns: LatestRuns;
  /** 連携セッションの一覧で選んでいる Claude（control + ]）。フロアで枠を付ける */
  selectedAgentId: string | null;
}

/** 一覧のタブ */
export type View = 'sessions' | 'tasks';

export type Action =
  | { type: 'view/set'; view: View }
  | { type: 'departments/set'; departments: Department[] }
  | { type: 'department/patch'; id: string; patch: Partial<Department> }
  | { type: 'department/remove'; id: string }
  | { type: 'sessions/upsert'; session: Session }
  | { type: 'session/patch'; id: string; patch: Partial<Session> }
  | { type: 'sessions/remove'; id: string }
  | { type: 'products/upsert'; product: Product }
  | { type: 'products/remove'; id: string }
  | { type: 'ledger/upsert'; productId: string; ledger: LedgerKind; row: LedgerRow }
  | { type: 'ledger/remove'; productId: string; ledger: LedgerKind; rowId: string }
  | { type: 'tasks/set'; tasks: Task[] }
  /** チケットだけを差し替える */
  | ({ type: 'tickets/set' } & TicketList)
  | { type: 'tasks/upsert'; task: Task }
  | { type: 'tasks/remove'; id: string }
  | { type: 'tasks/hide-statuses'; names: string[] }
  | { type: 'flowEdges/set'; zoneId: string; edges: FlowEdge[] }
  | { type: 'flowRun/received'; run: FlowRun }
  | { type: 'request/set'; zoneId: string; text: string }
  | { type: 'department/open'; zoneId: string }
  | { type: 'department/close' }
  | { type: 'dialog/open'; dialog: DialogState; returnTo?: ReturnTarget }
  | { type: 'dialog/close' }
  | { type: 'bookshelf/open'; zoneId: string; anchor: { x: number; y: number } }
  | { type: 'bookshelf/close' }
  | { type: 'toast/show'; text: string }
  | { type: 'unread/set'; unread: UnreadMap }
  | { type: 'latestRuns/set'; runs: LatestRuns }
  | { type: 'floor/size'; width: number; free: number; list: number }
  | { type: 'floor/office-height'; height: number | null }
  | { type: 'agent/select'; agentId: string | null };

export function initialState(data: { departments: Department[]; sessions: Session[]; products: Product[] }): AppState {
  return {
    view: 'sessions',
    departments: sortDepartments(data.departments),
    sessions: data.sessions,
    products: data.products,
    tasks: null,
    otherTickets: [],
    hiddenStatuses: [],
    ticketSync: null,
    flowEdges: {},
    runningSessions: [],
    requests: {},
    lastFlowRun: null,
    departmentId: null,
    dialog: null,
    returnTo: null,
    bookshelf: null,
    toast: null,
    selectedAgentId: null,
    unread: {},
    latestRuns: {},
    floorCols: 2,
    officeHeight: null,
    room: { free: 0, list: 0 },
    floorSize: { width: 0, height: 0 },
    listHeight: null,
  };
}

/** サーバーと同じ並び：col → row */
function sortDepartments(list: Department[]): Department[] {
  return [...list].sort((a, b) => a.col - b.col || a.row - b.row);
}

function upsertById<T extends { id: string }>(list: T[], item: T): T[] {
  return list.some((x) => x.id === item.id) ? list.map((x) => (x.id === item.id ? item : x)) : [...list, item];
}

function withoutKey<T>(rec: Record<string, T>, key: string): Record<string, T> {
  const { [key]: _removed, ...rest } = rec;
  return rest;
}

/** 消えた Claude をタスクから外す */
const detachTasks = (tasks: Task[] | null, gone: Set<string>): Task[] | null =>
  tasks?.map((t) => (t.sessionId !== null && gone.has(t.sessionId) ? { ...t, sessionId: null } : t)) ?? null;

export function reducer(state: AppState, action: Action): AppState {
  switch (action.type) {
    case 'view/set':
      return { ...state, view: action.view, bookshelf: null };
    case 'floor/size': {
      const { width, free, list } = action;
      const { office, list: listHeight } = splitHeights(state.officeHeight, free, list);
      // 1px に満たない差は、端数の出方の違いなので数えない（伸ばす→測り直すの繰り返しを防ぐ）
      if (width === state.floorSize.width && Math.abs(office - state.floorSize.height) < 1 && Math.abs(free - state.room.free) < 1 && Math.abs(list - state.room.list) < 1) return state;
      return { ...state, floorCols: floorColumns(width, state.floorCols), room: { free, list }, floorSize: { width, height: office }, listHeight };
    }
    case 'floor/office-height': {
      const { free, list } = state.room;
      const split = splitHeights(action.height, free, list);
      // 下限・上限に収めた高さを覚える（行き過ぎた分を、戻すときに空振りさせない）
      return { ...state, officeHeight: action.height === null ? null : split.office, floorSize: { ...state.floorSize, height: split.office }, listHeight: split.list };
    }
    case 'unread/set':
      return { ...state, unread: action.unread };
    case 'latestRuns/set':
      return { ...state, latestRuns: action.runs };
    case 'departments/set':
      return { ...state, departments: sortDepartments(action.departments) };
    case 'department/patch':
      return { ...state, departments: state.departments.map((d) => (d.id === action.id ? { ...d, ...action.patch } : d)) };
    case 'department/remove': {
      const gone = new Set(state.sessions.filter((s) => s.departmentId === action.id).map((s) => s.id));
      return {
        ...state,
        departments: state.departments.filter((d) => d.id !== action.id),
        sessions: state.sessions.filter((s) => s.departmentId !== action.id),
        products: state.products.filter((p) => p.departmentId !== action.id),
        // サーバーと同じく、タスクは担当なしで残す
        tasks: detachTasks(state.tasks, gone),
        flowEdges: withoutKey(state.flowEdges, action.id),
        requests: withoutKey(state.requests, action.id),
        runningSessions: state.runningSessions.filter((id) => !gone.has(id)),
        departmentId: state.departmentId === action.id ? null : state.departmentId,
        bookshelf: state.bookshelf?.zoneId === action.id ? null : state.bookshelf,
      };
    }
    case 'sessions/upsert':
      return { ...state, sessions: upsertById(state.sessions, action.session) };
    case 'session/patch':
      return { ...state, sessions: state.sessions.map((x) => (x.id === action.id ? { ...x, ...action.patch } : x)) };
    case 'sessions/remove':
      return {
        ...state,
        sessions: state.sessions.filter((s) => s.id !== action.id),
        tasks: detachTasks(state.tasks, new Set([action.id])),
        runningSessions: state.runningSessions.filter((id) => id !== action.id),
      };
    case 'products/upsert':
      return { ...state, products: upsertById(state.products, action.product) };
    case 'products/remove':
      return { ...state, products: state.products.filter((p) => p.id !== action.id) };
    case 'ledger/upsert':
      return {
        ...state,
        products: state.products.map((p) =>
          p.id === action.productId ? { ...p, [action.ledger]: upsertById(p[action.ledger], action.row) } : p,
        ),
      };
    case 'ledger/remove':
      return {
        ...state,
        products: state.products.map((p) =>
          p.id === action.productId ? { ...p, [action.ledger]: p[action.ledger].filter((r) => r.id !== action.rowId) } : p,
        ),
      };
    case 'tasks/set':
      return { ...state, tasks: action.tasks };
    case 'tickets/set':
      return { ...state, ticketSync: action.sync, otherTickets: action.others, tasks: state.tasks && [...state.tasks.filter((t) => !t.ticket), ...action.tickets] };
    case 'tasks/hide-statuses':
      return { ...state, hiddenStatuses: action.names };
    case 'tasks/upsert':
      return { ...state, tasks: upsertById(state.tasks ?? [], action.task) };
    case 'tasks/remove':
      return { ...state, tasks: state.tasks?.filter((t) => t.id !== action.id) ?? null };
    case 'flowEdges/set':
      return { ...state, flowEdges: { ...state.flowEdges, [action.zoneId]: action.edges } };
    case 'flowRun/received': {
      const { run } = action;
      const active = run.status === 'running';
      const rest = state.runningSessions.filter((id) => id !== run.sessionId);
      return { ...state, lastFlowRun: run, runningSessions: active ? [...rest, run.sessionId] : rest };
    }
    case 'request/set':
      return { ...state, requests: { ...state.requests, [action.zoneId]: action.text } };
    case 'department/open':
      return { ...state, departmentId: action.zoneId };
    case 'department/close':
      return { ...state, departmentId: null };
    case 'dialog/open':
      return { ...state, dialog: action.dialog, returnTo: action.returnTo ?? state.returnTo };
    case 'dialog/close':
      return { ...state, dialog: null, returnTo: null };
    case 'bookshelf/open':
      return { ...state, bookshelf: { zoneId: action.zoneId, anchor: action.anchor } };
    case 'bookshelf/close':
      return { ...state, bookshelf: null };
    case 'toast/show':
      return { ...state, toast: { text: action.text, id: (state.toast?.id ?? 0) + 1 } };
    case 'agent/select':
      return { ...state, selectedAgentId: action.agentId };
  }
}
