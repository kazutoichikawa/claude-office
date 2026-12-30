import type { RouterContext } from '@koa/router';
import * as repo from '@server/repository';
import { readJsonBody, sendJson } from '@server/lib/http';
import { logHook } from '@server/lib/hookLog';
import { publish } from '@server/lib/liveEvents';
import { flows, seenSkills } from '@server/lib/flowRunner';
import { advanceTasks } from '@server/lib/taskProgress';
import { detectSkillUse } from '@/domain/flow';
import { claudeCodeOpenUrl, findLinkToken, isClaudeCodeSessionId, isDesktopSessionId, stateFromHook, type HookInput } from '@/domain/sessionState';
import { errorForLog } from '@/domain/secrets';

type Hook = HookInput & { cwd?: unknown; prompt?: unknown; tool_name?: unknown; tool_input?: unknown; transcript_path?: unknown; last_assistant_message?: unknown };

/**
 * POST /api/hooks — Claude Code のフックの受け口（Unix ソケットだけ）。フックの JSON（標準入力の中身）をそのまま POST する。
 * 対象のセッション：?session=<このアプリのセッション ID> → 連携した Claude Code のセッション ID → session_id を URL に含むセッション。
 * 見つからなければ、最初のメッセージの目印 [claude-office:<token>] で、作成した Code のセッションに結びつける。
 * それも無く、同じ Claude Desktop のセッションがいれば（/clear などで Claude Code の ID だけ変わった）、その Claude に付け替える。
 * いないセッションはここでは足さない（オフィスを開いたときの同期で足す）。
 * フックを止めないよう、対象が無くても 202 を返す。
 */
export async function receiveClaudeCodeHook(ctx: RouterContext): Promise<void> {
  const h = readJsonBody(ctx) as Hook | null;
  const status = h ? stateFromHook(h) : null;
  const usedSkill = h ? detectSkillUse(h) : null;
  if (usedSkill) seenSkills.add(usedSkill);
  // Claude Desktop の Code セッションなら、フックの URL に ?host_session=local_… が付いてくる
  const hostQ = ctx.query.host_session;
  const host = isDesktopSessionId(hostQ) ? hostQ : undefined;
  if (!h || !status) {
    logHook(h, status, null, host);
    return sendJson(ctx, 202, { matched: null, status: null });
  }
  const explicit = typeof ctx.query.session === 'string' ? ctx.query.session : undefined;
  const ccId = isClaudeCodeSessionId(h.session_id) ? h.session_id : null;
  let session = explicit
    ? await repo.getSession(explicit)
    : ccId
      ? ((await repo.findSessionByClaudeCodeSessionId(ccId)) ?? (await repo.findSessionByClaudeSessionId(ccId)))
      : null;

  // 作成した Code のセッション：最初のメッセージの目印で結びつける（同期で先に未配属として足されていたら、そちらは外す）
  if ((!session || session.departmentId === null) && ccId) {
    const token = findLinkToken(h.prompt);
    const pending = token ? await repo.findSessionByLinkToken(token) : null;
    if (pending && session) {
      await repo.removeUnassignedSession(session.id);
      publish({ type: 'session-removed', sessionId: session.id });
      session = null;
    }
    const url = pending && claudeCodeOpenUrl({ claudeCodeSessionId: ccId, claudeDesktopSessionId: host });
    if (pending && url) {
      const linked = await repo.completeCodeLink(pending.id, {
        claudeCodeSessionId: ccId,
        claudeDesktopSessionId: host ?? null,
        url,
        status,
      });
      logHook(h, status, pending.id, host);
      if (typeof h.cwd === 'string') await repo.setSessionCwd(pending.id, h.cwd);
      if (linked) publish({ type: 'session-linked', session: linked });
      return sendJson(ctx, 202, { matched: pending.id, status, linked: true });
    }
  }

  if (!session && !explicit && host && h.hook_event_name === 'UserPromptSubmit' && ccId) {
    session = await repo.findSessionByDesktopSessionId(host);
    if (session) await repo.replaceClaudeCodeSessionId(session.id, ccId);
  }

  logHook(h, status, session?.id ?? null, host);
  if (!session) return sendJson(ctx, 202, { matched: null, status });
  await repo.setSessionStatus(session.id, status, host);
  // 作業フォルダ（フローの裏実行に使う）と、Desktop で手でスキルを使い終えたかの検知
  if (typeof h.cwd === 'string' && h.cwd !== session.claudeCodeCwd) await repo.setSessionCwd(session.id, h.cwd);
  await flows.onHook(session.id, h).catch((e) => console.error('[flow] フックの処理に失敗しました', errorForLog(e)));
  await advanceTasks(session.id, h).catch((e) => console.error('[task] 返答からタスクを進められませんでした', errorForLog(e)));
  const hostChanged = !!host && host !== session.claudeDesktopSessionId;
  if (session.status !== status || !session.claudeCodeConnected || hostChanged) {
    publish({ type: 'session-status', sessionId: session.id, status, ...(host ? { claudeDesktopSessionId: host } : {}) });
  }
  sendJson(ctx, 202, { matched: session.id, status });
}
