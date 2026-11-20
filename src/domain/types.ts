/** 向き（スプライトは right を左右反転して left を作る） */
export type Dir = 'up' | 'down' | 'left' | 'right';

/** インタラクトできる家具 */
export type FurnitureKey = 'shelf' | 'cab' | 'board' | 'desk';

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

/** Claude のセッション。部署の子（多対1）。1セッション = 部署の席に座る Claude 1体 */
export interface Session {
  id: string;
  /** Claude の名前 */
  title: string;
  /** Claude の体の色 */
  color: string;
  departmentId: string;
  status: SessionStatus;
  /** 紐づく Claude（chat/cowork）のセッションの URL（https://claude.ai/…）。「作業を確認する」で開く */
  url?: string;
  /** Claude Code のフックのイベントを受け取ったことがあるか（= Claude Code と連携済み） */
  claudeCodeConnected?: boolean;
}

/** プロダクト。部署の子（部署1つに複数） */
export interface Product {
  id: string;
  departmentId: string;
  icon: string;
  name: string;
  description: string;
}
