/** インタラクトできる家具 */
export type FurnitureKey = 'shelf' | 'cab' | 'board';

/** 1ステップで Claude がする行動 */
export type ActKind = 'in' | 'think' | 'read' | 'file' | 'type' | 'error' | 'check' | 'out';

export interface ScenarioStep {
  act: ActKind;
  /** ミリ秒 */
  dur: number;
}

export interface Scenario {
  id: string;
  /** 依頼文 */
  request: string;
  steps: ScenarioStep[];
}

/** 部署 = オフィス内の1区画（部屋）。col/row でグリッド上の位置を指定。Claude（chat/cowork）のプロジェクト1つと紐づく */
export interface Department {
  id: string;
  name: string;
  color: string;
  col: number;
  row: number;
  /** この部署の Claude が繰り返す仕事（デモ用） */
  scenarioId: string;
  /** 紐づく Claude プロジェクトの URL（https://claude.ai/…。未紐づけなら null） */
  claudeProjectUrl: string | null;
}

/** セッションの状態（Claude Code のフックイベントで切り替わる） */
export type SessionStatus = 'idle' | 'processing' | 'awaiting_approval' | 'awaiting_input';

/**
 * 画面上の Claude の状態。
 * Claude Code と連携済み（フックが届いたことがある）ならセッションの状態。
 * 未連携なら、セッション未紐づけ（URL なし）= unlinked、紐づけ済み = offline。
 */
export type AgentState = SessionStatus | 'unlinked' | 'offline';

/** 作成時に選ぶセッションの種類（Claude Desktop で始めるもの） */
export type NewSessionKind = 'code' | 'chat' | 'cowork';
/** 画面で作るときに選ぶ種類。スケジュールは Cowork に頼んで作るので、できて紐づくまでは種類なしで保存する */
export type StartKind = NewSessionKind | 'scheduler';

/** Claude のセッション。部署の子（多対1）。1セッション = 部署の席に座る Claude 1体 */
export interface Session {
  id: string;
  /** Claude の名前 */
  title: string;
  /** Claude の体の色 */
  color: string;
  /** 部署。null は未配属（Claude Desktop で始めた Code のセッションを自動で足したもの） */
  departmentId: string | null;
  /** 名前を Claude Desktop のタイトルに合わせ続けている（手で名前を変えるまで） */
  autoTitle?: boolean;
  status: SessionStatus;
  /** 紐づく Claude（chat/cowork）のセッションの URL（https://claude.ai/…）。一覧の行を押すと開く */
  url?: string;
  /** Claude Code のフックのイベントを受け取ったことがあるか（= Claude Code と連携済み） */
  claudeCodeConnected?: boolean;
  /** 作成時に選んだ種類（紐づく前の見た目に使う） */
  kind?: NewSessionKind;
  /** Claude Code のセッションの作業フォルダ（フックの cwd） */
  claudeCodeCwd?: string;
  /** 連携した Claude Code のセッション ID（フックの session_id） */
  claudeCodeSessionId?: string;
  /** Claude Desktop 側の Code セッション ID（local_…）。あれば Desktop のそのセッションを直接開ける */
  claudeDesktopSessionId?: string;
  /** 一覧での並び（部署ごとに、小さい順）。並び替えていなければ無い */
  sortOrder?: number;
}

/** プロダクトの費用・売上実績の1行 */
export interface LedgerRow {
  id: string;
  item: string;
  /** 金額（円） */
  amount: number;
}

/** 費用（costs）か売上実績（sales）か */
export type LedgerKind = 'costs' | 'sales';

/** プロダクトの作成・編集で送る項目 */
export interface ProductInput {
  name: string;
  /** 詳細（長文） */
  description: string;
  /** 目標売上（円） */
  targetRevenue: number;
  url: string | null;
}

/** プロダクト。部署の子（部署1つに複数）。費用・売上実績を子に持つ */
export interface Product extends ProductInput {
  id: string;
  departmentId: string;
  icon: string;
  costs: LedgerRow[];
  sales: LedgerRow[];
}

/** 本棚の資料の追加・編集で送る項目 */
export interface ShelfItemInput {
  title: string;
  /** 開く URL（http(s)） */
  url: string;
}

/** 部署の本棚に置く資料。部署の子（部署1つに複数） */
export interface ShelfItem extends ShelfItemInput {
  id: string;
  departmentId: string;
}

/** タスクのステータス：TODO / 進行中 / レビュー中 / 完了 */
export type TaskStatus = 'todo' | 'doing' | 'review' | 'done';

/** タスクの種別：調査 / 作業 / 実装 */
export type TaskKind = 'research' | 'work' | 'build';

/** タスクの作成・編集で送る項目 */
export interface TaskInput {
  title: string;
  /** 種別。発行するセッションの種類が決まる（TASK_KIND_LOOK） */
  kind: TaskKind;
  status: TaskStatus;
  /** 期間（YYYY-MM-DD。両端の日を含む）。日程なしなら両方 null */
  startDate: string | null;
  endDate: string | null;
  /** 参照URL。無ければ空 */
  refUrl: string;
  /** このタスクが出てきた会議 */
  meeting: string;
  /** 目安時間（分） */
  minutes: number | null;
  /** 手順。手書きのものを、Claude が具体化して書き直す */
  steps: string;
  /** 担当の Claude（セッション） */
  sessionId: string | null;
}

/** タスクの参照資料（この Mac の中に保存したファイル） */
export interface TaskFile {
  id: string;
  name: string;
  /** 大きさ（バイト） */
  size: number;
  /** 保存場所のフルパス。Code への指示に書く */
  path: string;
}

/** 手順の具体化：none=まだ頼んでいない / asked=頼んで、できるのを待っている / ready=できた（か、手順のまま作業を始めた） */
export type StepsState = 'none' | 'asked' | 'ready';

/** タスク。担当の Claude が消えても、担当なしとして残る */
export interface Task extends TaskInput {
  id: string;
  files: TaskFile[];
  stepsState: StepsState;
  /** 外部のチケット（Jira）なら付く。タスクの表には無く、中身は取得したもの（src/domain/ticket.ts） */
  ticket?: TicketInfo;
}

export interface TicketInfo {
  key: string;
  url: string;
  /** Jira でのステータスの名前 */
  statusName: string;
  /** 中身を取得できているか */
  loaded: boolean;
  /** 開始日の項目があるか（無ければ、変えられるのは期限だけ） */
  hasStartDate: boolean;
  level: TicketLevel;
  /** 親のチケット（サブタスクなら親のタスク、タスクならエピック）。無ければ null */
  parent: TicketParent | null;
  /** エピックなら付く。まだ数えられていなければ無い */
  epic?: EpicProgress;
}

/** エピックの進み具合。タスクとサブタスクは、ほかの人の担当も数える */
export interface EpicProgress {
  /** 期日（YYYY-MM-DD）。無ければ null */
  dueDate: string | null;
  tasks: { done: number; total: number };
  subtasks: { done: number; total: number };
}

/** チケットの階層：epic の下に task、その下に subtask */
export type TicketLevel = 'epic' | 'task' | 'subtask';

export interface TicketParent {
  key: string;
  status: TaskStatus;
  title: string;
  url: string;
  level: TicketLevel;
  /** エピックなら付く。まだ数えられていなければ無い */
  epic?: EpicProgress;
}
