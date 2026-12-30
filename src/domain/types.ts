/** インタラクトできる家具 */
export type FurnitureKey = 'shelf' | 'cab' | 'board';

/** 1ステップで Claude がする行動 */
export type ActKind = 'in' | 'think' | 'read' | 'file' | 'type' | 'error' | 'check' | 'out';

export interface ScenarioStep {
  act: ActKind;
  emoji: string;
  text: string;
  /** ミリ秒（速度 1.0 のとき） */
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

/** Claude のセッション。部署の子（多対1）。1セッション = 部署の席に座る Claude 1体 */
export interface Session {
  id: string;
  /** Claude の名前 */
  title: string;
  /** Claude の体の色 */
  color: string;
  /** 部署。null は未紐づけ（Claude Desktop で始めた Code のセッションを自動で足したもの） */
  departmentId: string | null;
  /** 名前を Claude Desktop のタイトルに合わせ続けている（手で名前を変えるまで） */
  autoTitle?: boolean;
  status: SessionStatus;
  /** 紐づく Claude（chat/cowork）のセッションの URL（https://claude.ai/…）。「作業を確認する」で開く */
  url?: string;
  /** Claude Code のフックのイベントを受け取ったことがあるか（= Claude Code と連携済み） */
  claudeCodeConnected?: boolean;
  /** 作成時に選んだ種類（紐づく前の見た目に使う） */
  kind?: NewSessionKind;
  /** Claude Code のセッションの作業フォルダ（フックの cwd）。フローで続きを裏実行するのに使う */
  claudeCodeCwd?: string;
  /** 連携した Claude Code のセッション ID（フックの session_id） */
  claudeCodeSessionId?: string;
  /** Claude Desktop 側の Code セッション ID（local_…）。あれば Desktop のそのセッションを直接開ける */
  claudeDesktopSessionId?: string;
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
  /** 資料フォルダ（Obsidian の保管庫の中のパス）。未設定なら null */
  docPath: string | null;
}

/** プロダクト。部署の子（部署1つに複数）。費用・売上実績を子に持つ */
export interface Product extends ProductInput {
  id: string;
  departmentId: string;
  icon: string;
  costs: LedgerRow[];
  sales: LedgerRow[];
}
