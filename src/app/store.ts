import { floorColumns } from '@/domain/floorPlan';
import type { UnreadMap } from '@/domain/unread';
import type { Department, LedgerKind, LedgerRow, NewSessionKind, Product, Session } from '@/domain/types';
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
  | { kind: 'assignDepartment'; agentId: string }
  | { kind: 'claudeCodePicker'; agentId: string }
  | { kind: 'addSession'; zoneId: string }
  | { kind: 'codeWaiting'; agentId: string; openUrl: string }
  | { kind: 'newChatUrl'; agentId: string; sessionKind: NewSessionKind; openUrl: string }
  | { kind: 'sessionUrl'; agentId: string }
  // プロダクト
  | { kind: 'productDetail'; productId: string }
  | { kind: 'productForm'; zoneId: string; productId?: string }
  | { kind: 'deleteProduct'; productId: string }
  | { kind: 'ledger'; ledger: LedgerKind; productId: string; focusRowId?: string }
  | { kind: 'ledgerRowForm'; ledger: LedgerKind; productId: string; rowId?: string }
  | { kind: 'deleteLedgerRow'; ledger: LedgerKind; productId: string; rowId: string }
  // フロー
  | { kind: 'flow'; zoneId: string };

/** ダイアログを閉じたあとにフォーカスを戻す先（ID で持つ） */
export interface ReturnTarget {
  zoneId?: string;
  productId?: string;
  agentId?: string;
  /** 吹き出しから開いた（戻り先は名簿のボタンより吹き出しを先に探す） */
  bubble?: boolean;
}

export interface AppState {
  departments: Department[];
  sessions: Session[];
  products: Product[];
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
  /** フロアの枠の大きさ（px）。height は、画面の下に余白を残さないために要る高さ */
  floorSize: { width: number; height: number };
  /** まだ読んでいない返答（セッション ID → 返答の時刻など） */
  unread: UnreadMap;
  /** 連携セッションの一覧で選んでいる Claude（control + ]）。フロアで枠を付ける */
  selectedAgentId: string | null;
}

export type Action =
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
  | { type: 'floor/size'; width: number; height: number }
  | { type: 'agent/select'; agentId: string | null };

export function initialState(data: { departments: Department[]; sessions: Session[]; products: Product[] }): AppState {
  return {
    departments: sortDepartments(data.departments),
    sessions: data.sessions,
    products: data.products,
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
    floorCols: 2,
    floorSize: { width: 0, height: 0 },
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

export function reducer(state: AppState, action: Action): AppState {
  switch (action.type) {
    case 'floor/size': {
      const { width, height } = action;
      // 1px に満たない差は、端数の出方の違いなので数えない（伸ばす→測り直すの繰り返しを防ぐ）
      if (width === state.floorSize.width && Math.abs(height - state.floorSize.height) < 1) return state;
      return { ...state, floorCols: floorColumns(width, state.floorCols), floorSize: { width, height } };
    }
    case 'unread/set':
      return { ...state, unread: action.unread };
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
    case 'flowEdges/set':
      return { ...state, flowEdges: { ...state.flowEdges, [action.zoneId]: action.edges } };
    case 'flowRun/received': {
      const { run } = action;
      const active = run.status === 'running' || run.status === 'waiting';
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
