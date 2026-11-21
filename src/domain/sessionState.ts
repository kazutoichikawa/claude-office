import type { AgentState, SessionStatus } from './types';

/** Claude Code のフックから届く JSON（使う項目だけ） */
export interface HookInput {
  hook_event_name?: unknown;
  session_id?: unknown;
  notification_type?: unknown;
}

/**
 * フックのイベント → セッションの状態。状態を変えないイベントは null。
 *
 * | 状態     | イベント |
 * | 処理中   | UserPromptSubmit（依頼を受けた時）、PreToolUse / PostToolUse（ツールを使うたび） |
 * | 承認待ち | PermissionRequest、Notification の permission_prompt |
 * | 回答待ち | Notification の elicitation_dialog / agent_needs_input |
 * | 待機中   | Stop（応答が終わった時）、SessionStart |
 */
export function stateFromHook(h: HookInput): SessionStatus | null {
  switch (h.hook_event_name) {
    case 'UserPromptSubmit':
    case 'PreToolUse':
    case 'PostToolUse':
      return 'processing';
    case 'PermissionRequest':
      return 'awaiting_approval';
    case 'Notification':
      if (h.notification_type === 'permission_prompt') return 'awaiting_approval';
      if (h.notification_type === 'elicitation_dialog' || h.notification_type === 'agent_needs_input') return 'awaiting_input';
      return null;
    case 'Stop':
    case 'SessionStart':
      return 'idle';
    default:
      return null;
  }
}

/** 状態ごとの見た目（絵文字・ラベル・色） */
export const STATE_LOOK: Record<AgentState, { label: string; emoji: string; color: string }> = {
  processing: { label: '処理中', emoji: '💻', color: '#3ddc84' },
  awaiting_approval: { label: '承認待ち', emoji: '🙋', color: '#f2b84b' },
  awaiting_input: { label: '回答待ち', emoji: '❓', color: '#4aa3df' },
  idle: { label: '待機中', emoji: '💻', color: '#9aa3d0' },
  unlinked: { label: 'セッション未紐づけ', emoji: '❗', color: '#e0705a' },
  offline: { label: 'Claude Code 未連携', emoji: '💬', color: '#9aa3d0' },
};

/** Claude Code と未連携の状態（ずっとタイピング。セッション未紐づけなら ❗ で紐づけを促す） */
export const isOffline = (s: AgentState) => s === 'unlinked' || s === 'offline';

/** Claude の状態：Claude Code と連携済みならセッションの状態、未連携なら unlinked / offline */
export function agentStateOf(
  session: { url?: string; status: SessionStatus; claudeCodeConnected?: boolean } | undefined,
): AgentState {
  if (!session?.claudeCodeConnected) return session?.url ? 'offline' : 'unlinked';
  // 知らない値（古いデータなど）は待機中として扱う
  return session.status in STATE_LOOK ? session.status : 'idle';
}

/** 紐づいているセッションの種類（見た目を変える） */
export type SessionKind = 'code' | 'chat' | 'cowork' | 'none';

/**
 * セッションの種類。主に sessions.url のパスの先頭で決める。
 * - https://claude.ai/code/…、または Claude Code と連携済み（フックが届いたことがある）→ code
 * - https://claude.ai/cowork/… → cowork
 * - それ以外の claude.ai の URL（/chat/… など）→ chat
 * - 未紐づけ → none
 */
export function sessionKindOf(session: { url?: string; claudeCodeConnected?: boolean } | undefined): SessionKind {
  const first = urlSegment(session?.url);
  if (first === 'code' || session?.claudeCodeConnected) return 'code';
  if (first === 'cowork') return 'cowork';
  return first === null ? 'none' : 'chat';
}

/** URL のパスの先頭（'code' / 'cowork' / 'chat' …）。URL が無い・読めないときは null */
function urlSegment(url: string | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).pathname.split('/').filter(Boolean)[0]?.toLowerCase() ?? '';
  } catch {
    return null;
  }
}

/** Claude Desktop の Code セッション ID（local_…）の形。Desktop のリンクが受け付ける形と同じ */
export const isDesktopSessionId = (v: unknown): v is string => typeof v === 'string' && /^local_[A-Za-z0-9-]{1,64}$/.test(v);

/**
 * Claude Code のセッションを Claude Desktop で開く URL。
 * Desktop の Code セッション ID があれば直接開き、無ければ（ターミナルのセッション）Desktop に取り込んで開く。
 */
export function claudeCodeOpenUrl(session: { claudeCodeSessionId?: string; claudeDesktopSessionId?: string } | undefined): string | null {
  if (session?.claudeDesktopSessionId) return `claude://code/continue?session=${encodeURIComponent(session.claudeDesktopSessionId)}`;
  if (session?.claudeCodeSessionId) return `claude://resume?session=${encodeURIComponent(session.claudeCodeSessionId)}`;
  return null;
}

/** サーバーが覚えている直近のフック1件（GET /api/hooks/recent と同じ形） */
export interface HookLogEntry {
  at: string;
  event: unknown;
  sessionId: unknown;
  /** Claude Desktop 側の Code セッション ID（フックの URL の host_session。ターミナルのセッションでは無い） */
  hostSessionId?: string;
  cwd?: unknown;
  status: SessionStatus | null;
  /** 結びついたこのアプリのセッション ID */
  matched: string | null;
}

/** 連携先として選べる Claude Code のセッション（直近にフックを送ってきたもの） */
export interface HookCandidate {
  /** フックの session_id（Claude Code 側のセッション ID） */
  claudeCodeSessionId: string;
  /** 作業フォルダ */
  cwd?: string;
  lastEvent: string;
  lastAt: string;
  /** 直近の分かっている状態 */
  status: SessionStatus | null;
  /** すでに結びついているこのアプリのセッション */
  linkedTo: string | null;
  /** Claude Desktop 側の Code セッション ID（分かっていれば） */
  hostSessionId?: string;
}

/** 直近のフック（新しい順）を Claude Code のセッションごとにまとめる。新しく動いたものが先 */
export function hookCandidates(logs: HookLogEntry[]): HookCandidate[] {
  const out = new Map<string, HookCandidate>();
  for (const h of logs) {
    if (typeof h.sessionId !== 'string' || !h.sessionId) continue;
    const c = out.get(h.sessionId);
    if (!c) {
      out.set(h.sessionId, {
        claudeCodeSessionId: h.sessionId,
        cwd: typeof h.cwd === 'string' ? h.cwd : undefined,
        lastEvent: String(h.event ?? ''),
        lastAt: h.at,
        status: h.status,
        linkedTo: h.matched,
        ...(h.hostSessionId ? { hostSessionId: h.hostSessionId } : {}),
      });
    } else {
      if (c.status === null && h.status) c.status = h.status;
      if (!c.hostSessionId && h.hostSessionId) c.hostSessionId = h.hostSessionId;
    }
  }
  return [...out.values()];
}
