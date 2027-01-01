import type { AgentState, NewSessionKind, SessionStatus, StartKind } from '@/domain/types';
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
 * runUrl＝スケジュールのタスクが動かした回があれば、そちら
 */
export function sessionOpenUrl(
  s: { url?: string; claudeCodeConnected?: boolean; claudeCodeSessionId?: string; claudeDesktopSessionId?: string },
  runUrl?: string,
): string | null {
  if (runUrl) return desktopOpenUrl(runUrl);
  return (s.claudeCodeConnected ? claudeCodeOpenUrl(s) : null) ?? (s.url ? desktopOpenUrl(s.url) : null);
}

/** 始まったセッションを、作成した Claude に結びつける目印（最初のメッセージに入れる） */
export const linkMarker = (token: string): string => `[claude-office:${token}]`;

/** 目印の token（英小文字と数字 8 文字） */
export function createLinkToken(): string {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return [...bytes].map((b) => chars[b % chars.length]).join('');
}

/** メッセージ（フックの prompt）に入っている目印の token。無ければ null。前の名前（claude-company）の目印も読む */
export function findLinkToken(prompt: unknown): string | null {
  if (typeof prompt !== 'string') return null;
  return /\[claude-(?:office|company):([a-z0-9]{8})\]/.exec(prompt)?.[1] ?? null;
}

/**
 * 最初のメッセージに入れる目印。Code だけに入れる（送信時のフックで結びつく）。
 * チャット・Cowork はフックが無いので何も入れず、アプリが Desktop の一覧から始まった会話を見つける（server/lib/autoLink.ts）
 */
export const linkLine = (kind: NewSessionKind, token: string | undefined): string => (kind === 'code' && token ? linkMarker(token) : '');

/** 作成したセッションを Claude Desktop で始めるリンク（最初のメッセージを入力欄に入れて開く。送信は利用者）。department が無ければ、部署に属さない Claude */
export function newSessionOpenUrl(kind: StartKind, o: { department?: string; name: string; token?: string }): string {
  const who = `${o.department ? `${o.department}の` : ''}「${o.name}」`;
  // スケジュールを作る画面を直接開くリンクは無いので、Cowork に頼む
  if (kind === 'scheduler') return newSessionUrl('cowork', `${who}のスケジュールのタスクを作ります。いつ、何をするかを私に聞いてから、作成してください。`);
  const intro = `${who}として作業を始めます。`;
  return newSessionUrl(kind, [intro, linkLine(kind, o.token)].filter(Boolean).join('\n\n'));
}

/**
 * 送信された最初のメッセージの「〇〇として作業を始めます」から、〇〇（Claude の名前）を読む。送る前に書き換えた名前を、セッション名にするため。
 * 「」は無くてもよく、前の部署名は除く。読めなければ null
 */
export function nameFromPrompt(prompt: unknown, department?: string): string | null {
  const who = typeof prompt === 'string' ? /^\s*([^\n]+?)として作業を始めます/.exec(prompt)?.[1].trim() : undefined;
  if (!who) return null;
  const lead = department && [`${department}の`, `「${department}」の`].find((d) => who.startsWith(d));
  const rest = lead ? who.slice(lead.length).trim() : who;
  const name = (/^(?:.*?の)?「(.+)」$/.exec(rest)?.[1] ?? rest).trim();
  return name ? autoSessionTitle(name, null) : null;
}

/** 新しいセッションを、入力欄に q を入れて Claude Desktop で開くリンク */
export function newSessionUrl(kind: NewSessionKind, q: string): string {
  if (kind === 'code') return `claude://code/new?${new URLSearchParams({ q })}`;
  return kind === 'cowork' ? `claude://cowork/new?${new URLSearchParams({ q })}` : `claude://claude.ai/new?${new URLSearchParams({ q, surface: 'chat' })}`;
}

/** Claude Desktop の Code セッション ID（local_…）の形。Desktop のリンクが受け付ける形と同じ */
export const isDesktopSessionId = (v: unknown): v is string => typeof v === 'string' && /^local_[A-Za-z0-9-]{1,64}$/.test(v);

/** Claude Code のセッション ID（UUID）の形。claude コマンドに渡すので、オプション（--…）になる値を通さない */
export const isClaudeCodeSessionId = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v);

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
