import { floorColumns, splitHeights } from '@/domain/floorPlan';
import type { TicketList, TicketSync } from '@/domain/ticket';
import type { LatestRuns } from '@/domain/latestRun';
import type { UnreadMap } from '@/domain/unread';
import type { Department, LedgerKind, LedgerRow, Product, Session, ShelfItem, StartKind, Task, TaskStatus } from '@/domain/types';

/** 開いているモーダルの画面 */
export type DialogState =
  // 部署・Claude
  | { kind: 'createDepartment' }
  /** 未紐づけの部署に、Claude プロジェクトの URL を貼って紐づける */
  | { kind: 'departmentProject'; zoneId: string }
  | { kind: 'renameDepartment'; zoneId: string }
  | { kind: 'deleteDepartment'; zoneId: string }
  | { kind: 'renameAgent'; agentId: string }
  | { kind: 'deleteSession'; agentId: string }
  | { kind: 'addSession'; zoneId: string }
  | { kind: 'codeWaiting'; agentId: string; openUrl: string }
  | { kind: 'newChatUrl'; agentId: string; sessionKind: StartKind; openUrl: string }
  /** すでにあるセッションの URL を貼って、未紐づけの Claude に登録する（プロジェクトは開かない） */
  | { kind: 'linkUrl'; agentId: string }
  // プロダクト
  | { kind: 'productDetail'; productId: string }
  | { kind: 'productForm'; zoneId: string; productId?: string }
  | { kind: 'deleteProduct'; productId: string }
  | { kind: 'ledger'; ledger: LedgerKind; productId: string; focusRowId?: string }
  | { kind: 'ledgerRowForm'; ledger: LedgerKind; productId: string; rowId?: string }
  | { kind: 'deleteLedgerRow'; ledger: LedgerKind; productId: string; rowId: string }
  // タスク
  /** taskId なし：作成 */
  /** error は、開いたときに出しておくエラー */
  | { kind: 'taskForm'; taskId?: string; /** 追加するときの、はじめのステータス */ status?: TaskStatus; error?: string }
  | { kind: 'deleteTask'; taskId: string }
  /** 担当に、すでにあるセッションの URL を貼って登録する */
  | { kind: 'taskUrl'; taskId: string }
  /** チケット（Jira）のステータスを選ぶ */
  | { kind: 'moveTicket'; taskId: string }
  /** タスクを Jira に移す */
  | { kind: 'taskToTicket'; taskId: string };

/** 浮かぶメニュー（Claude・部署・セッションを作る種類）と、出す位置（画面の左上から） */
export type MenuState = { x: number; y: number } & ({ kind: 'agent'; agentId: string } | { kind: 'department'; zoneId: string } | { kind: 'newSession'; /** null は部署に属さない */ zoneId: string | null; /** Claude を出す、フロアの中の位置 */ at: { x: number; y: number } });

/** セッションを作って Claude Desktop を開いたあと、送信を待つ画面 */
export const waitingDialog = (kind: StartKind, agentId: string, openUrl: string): DialogState =>
  kind === 'code' ? { kind: 'codeWaiting', agentId, openUrl } : { kind: 'newChatUrl', agentId, sessionKind: kind, openUrl };

/** ダイアログを閉じたあとにフォーカスを戻す先（ID で持つ） */
export interface ReturnTarget {
  zoneId?: string;
  productId?: string;
  agentId?: string;
  /** 吹き出しから開いた（戻り先は一覧のボタンより吹き出しを先に探す） */
  bubble?: boolean;
}

export interface AppState {
  /** 開いているタブ。オフィスも切り替わる（tasks は工場） */
  view: View;
  departments: Department[];
  sessions: Session[];
  products: Product[];
  /** 全部署の本棚の資料（足した順） */
  shelfItems: ShelfItem[];
  /** タスクと、Jira のチケット（ticket が付いたもの）。null はまだ読めていない */
  tasks: Task[] | null;
  /** Jira に移したタスクの ID → 代わりのチケットの ID。チケットが届いたら、元のタスクは外す */
  movedTasks: Record<string, string>;
  /** 「タスク」の絞り込みで隠している、Jira のステータスの名前。一覧と工場の両方に効く */
  hiddenStatuses: string[];
  /** チケットの取得の様子。null はまだ読めていない */
  ticketSync: TicketSync | null;
  /** 右クリックなどで浮かべているメニュー */
  menu: MenuState | null;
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
  /** 一覧での並び。並び替えていないものは undefined */
  | { type: 'sessions/order'; order: Map<string, number | undefined> }
  | { type: 'session/patch'; id: string; patch: Partial<Session> }
  | { type: 'sessions/remove'; id: string }
  | { type: 'products/upsert'; product: Product }
  | { type: 'products/remove'; id: string }
  | { type: 'shelfItems/upsert'; item: ShelfItem }
  | { type: 'shelfItems/remove'; id: string }
  | { type: 'ledger/upsert'; productId: string; ledger: LedgerKind; row: LedgerRow }
  | { type: 'ledger/remove'; productId: string; ledger: LedgerKind; rowId: string }
  | { type: 'tasks/set'; tasks: Task[] }
  /** チケットだけを差し替える */
  | ({ type: 'tickets/set' } & TicketList)
  | { type: 'tasks/upsert'; task: Task }
  | { type: 'tasks/remove'; id: string }
  | { type: 'tasks/moved'; from: string; to: string }
  | { type: 'tasks/hide-statuses'; names: string[] }
  | { type: 'menu/open'; menu: MenuState }
  | { type: 'menu/close' }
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

/** Jira に移したタスクを、代わりのチケットがそろったところで外す（一度に入れ替えて、工場の Claude が着替えられるように） */
function withoutMoved(state: AppState): AppState {
  const ids = new Set(state.tasks?.map((t) => t.id));
  const gone = (id: string) => id in state.movedTasks && ids.has(state.movedTasks[id]);
  return state.tasks?.some((t) => gone(t.id)) ? { ...state, tasks: state.tasks.filter((t) => !gone(t.id)) } : state;
}

export function initialState(data: { departments: Department[]; sessions: Session[]; products: Product[]; shelfItems: ShelfItem[] }): AppState {
  return {
    view: 'sessions',
    departments: sortDepartments(data.departments),
    sessions: data.sessions,
    products: data.products,
    shelfItems: data.shelfItems,
    tasks: null,
    movedTasks: {},
    hiddenStatuses: [],
    ticketSync: null,
    menu: null,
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

/** 消えた Claude をタスクから外す */
const detachTasks = (tasks: Task[] | null, gone: Set<string>): Task[] | null =>
  tasks?.map((t) => (t.sessionId !== null && gone.has(t.sessionId) ? { ...t, sessionId: null } : t)) ?? null;

export function reducer(state: AppState, action: Action): AppState {
  switch (action.type) {
    case 'view/set':
      return { ...state, view: action.view, bookshelf: null, menu: null };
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
        shelfItems: state.shelfItems.filter((i) => i.departmentId !== action.id),
        // サーバーと同じく、タスクは担当なしで残す
        tasks: detachTasks(state.tasks, gone),
        bookshelf: state.bookshelf?.zoneId === action.id ? null : state.bookshelf,
      };
    }
    case 'sessions/upsert':
      return { ...state, sessions: upsertById(state.sessions, action.session) };
    case 'sessions/order':
      return { ...state, sessions: state.sessions.map((s) => (action.order.has(s.id) ? { ...s, sortOrder: action.order.get(s.id) } : s)) };
    case 'session/patch':
      return { ...state, sessions: state.sessions.map((x) => (x.id === action.id ? { ...x, ...action.patch } : x)) };
    case 'sessions/remove':
      return {
        ...state,
        sessions: state.sessions.filter((s) => s.id !== action.id),
        tasks: detachTasks(state.tasks, new Set([action.id])),
      };
    case 'products/upsert':
      return { ...state, products: upsertById(state.products, action.product) };
    case 'products/remove':
      return { ...state, products: state.products.filter((p) => p.id !== action.id) };
    case 'shelfItems/upsert':
      return { ...state, shelfItems: upsertById(state.shelfItems, action.item) };
    case 'shelfItems/remove':
      return { ...state, shelfItems: state.shelfItems.filter((i) => i.id !== action.id) };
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
      return withoutMoved({ ...state, ticketSync: action.sync, tasks: state.tasks && [...state.tasks.filter((t) => !t.ticket), ...action.tickets] });
    case 'tasks/hide-statuses':
      return { ...state, hiddenStatuses: action.names };
    case 'tasks/upsert':
      return withoutMoved({ ...state, tasks: upsertById(state.tasks ?? [], action.task) });
    case 'tasks/moved':
      return withoutMoved({ ...state, movedTasks: { ...state.movedTasks, [action.from]: action.to } });
    case 'tasks/remove':
      return { ...state, tasks: state.tasks?.filter((t) => t.id !== action.id) ?? null };
    case 'menu/open':
      return { ...state, menu: action.menu };
    case 'menu/close':
      return { ...state, menu: null };
    case 'dialog/open':
      return { ...state, menu: null, dialog: action.dialog, returnTo: action.returnTo ?? state.returnTo };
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
