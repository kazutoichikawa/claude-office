import type { AgentState, NewSessionKind, SessionStatus } from '@/domain/types';
import { CLAUDE_NAME_MAX, toClaudeDesktopUrl } from '@/domain/rules';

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

/** 状態ごとの見た目（ラベル・色・吹き出しの絵文字）。吹き出しは、利用者の対応が要る状態だけに出す（ほかは null） */
export const STATE_LOOK: Record<AgentState, { label: string; emoji: string | null; color: string }> = {
  processing: { label: '処理中', emoji: null, color: '#3ddc84' },
  awaiting_approval: { label: '承認待ち', emoji: '🙋', color: '#f2b84b' },
  awaiting_input: { label: '回答待ち', emoji: '❓', color: '#4aa3df' },
  idle: { label: '待機中', emoji: null, color: '#9aa3d0' },
  unlinked: { label: 'セッション未紐づけ', emoji: '❗', color: '#e0705a' },
  offline: { label: 'Claude Code 未連携', emoji: null, color: '#9aa3d0' },
};

/** Claude の状態：Claude Code と連携済みならセッションの状態、未連携なら unlinked / offline */
export function agentStateOf(
  session: { url?: string; status: SessionStatus; claudeCodeConnected?: boolean } | undefined,
): AgentState {
  if (!session?.claudeCodeConnected) return session?.url ? 'offline' : 'unlinked';
  // 知らない値（古いデータなど）は待機中として扱う
  return session.status in STATE_LOOK ? session.status : 'idle';
}

/** 紐づいているセッションの種類（見た目を変える） */
export type SessionKind = 'code' | 'chat' | 'cowork' | 'scheduler' | 'none';

/**
 * セッションの種類（見た目に使う）。
 * - URL：https://claude.ai/scheduled-task/…（スケジュールのタスク）→ scheduler（Claude Code と連携していても優先）、
 *   https://claude.ai/code/… や claude://code/…・claude://resume…（Desktop の Code セッション）→ code、
 *   https://claude.ai/cowork/… → cowork、それ以外の claude.ai の URL → chat
 * - URL が無ければ、Claude Code と連携済みなら code、作成時に選んだ種類（kind）があればそれ
 * - どれも無ければ none
 */
export function sessionKindOf(
  session: { url?: string; claudeCodeConnected?: boolean; kind?: NewSessionKind } | undefined,
): SessionKind {
  const first = urlSegment(session?.url);
  if (first === 'scheduled-task') return 'scheduler';
  if (first === 'code' || session?.claudeCodeConnected) return 'code';
  if (first === 'cowork') return 'cowork';
  if (first !== null) return 'chat';
  return session?.kind ?? 'none';
}

/** URL のパスの先頭（'code' / 'cowork' / 'chat' …）。claude:// は Desktop の Code セッションなので 'code'。URL が無い・読めないときは null */
function urlSegment(url: string | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    if (u.protocol === 'claude:') {
      if (u.host === 'code' || u.host === 'resume') return 'code';
      // claude://claude.ai/… は https://claude.ai/… と同じパスで見分ける
      if (u.host !== 'claude.ai') return u.host;
    }
    return u.pathname.split('/').filter(Boolean)[0]?.toLowerCase() ?? '';
  } catch {
    return null;
  }
}

/** sessions.url を Claude Desktop で開くリンク。claude:// はそのまま、https://claude.ai/… は claude://claude.ai/… に */
export const desktopOpenUrl = (url: string): string => (url.startsWith('claude://') ? url : toClaudeDesktopUrl(url));

/**
 * セッションを Claude Desktop で開くリンク。Claude Code と連携済みならその Code セッション、無ければ url。どちらも無ければ null。
 * unreadUrl＝まだ読んでいない返答が別の場所にある（スケジュールのタスクが動かした回）なら、そちら
 */
export function sessionOpenUrl(
  s: { url?: string; claudeCodeConnected?: boolean; claudeCodeSessionId?: string; claudeDesktopSessionId?: string },
  unreadUrl?: string,
): string | null {
  if (unreadUrl) return desktopOpenUrl(unreadUrl);
  return (s.claudeCodeConnected ? claudeCodeOpenUrl(s) : null) ?? (s.url ? desktopOpenUrl(s.url) : null);
}

/** 始まったセッションを、作成した Claude に結びつける目印（最初のメッセージに入れる） */
export const linkMarker = (token: string): string => `[claude-company:${token}]`;

/** 目印の token（英小文字と数字 8 文字） */
export function createLinkToken(): string {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return [...bytes].map((b) => chars[b % chars.length]).join('');
}

/** メッセージ（フックの prompt）に入っている目印の token。無ければ null */
export function findLinkToken(prompt: unknown): string | null {
  if (typeof prompt !== 'string') return null;
  return /\[claude-company:([a-z0-9]{8})\]/.exec(prompt)?.[1] ?? null;
}

/** 紐づけのスキルの名前（claude/skill にある。Claude Desktop に入れておく） */
export const LINK_SKILL = 'company-link';

/**
 * 最初のメッセージに入れる、紐づけの一文。Code は目印だけ（送信時のフックで結びつく）。
 * チャット・Cowork はフックが無いので、スキルに目印を知らせてもらう（使われなくても、アプリが Desktop の一覧から見つける）
 */
export const linkLine = (kind: NewSessionKind, token: string): string =>
  kind === 'code' ? linkMarker(token) : `はじめに ${LINK_SKILL} スキル（claude-company の link_session ツール）を使って、この会話を紐づけてください ${linkMarker(token)}`;

/** 作成したセッションを Claude Desktop で始めるリンク（最初のメッセージを入力欄に入れて開く。送信は利用者） */
export function newSessionOpenUrl(kind: NewSessionKind, o: { department: string; name: string; token?: string }): string {
  const intro = `${o.department}の「${o.name}」として作業を始めます。`;
  return newSessionUrl(kind, o.token ? `${intro}\n\n${linkLine(kind, o.token)}` : intro);
}

/** 新しいセッションを、入力欄に q を入れて Claude Desktop で開くリンク */
export function newSessionUrl(kind: NewSessionKind, q: string): string {
  if (kind === 'code') return `claude://code/new?${new URLSearchParams({ q })}`;
  return kind === 'cowork' ? `claude://cowork/new?${new URLSearchParams({ q })}` : `claude://claude.ai/new?${new URLSearchParams({ q, surface: 'chat' })}`;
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

/** 自動で足したセッションの名前：Claude Desktop のタイトル。まだ無ければ作業フォルダの名前。長ければ … で切る */
export function autoSessionTitle(desktopTitle: string | null | undefined, cwd: string | null | undefined): string {
  const raw = desktopTitle?.trim().replace(/\s+/g, ' ') || cwd?.split('/').filter(Boolean).pop()?.trim() || 'Claude';
  const chars = [...raw];
  return chars.length > CLAUDE_NAME_MAX ? `${chars.slice(0, CLAUDE_NAME_MAX - 1).join('')}…` : raw;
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
