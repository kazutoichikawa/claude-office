import type { RouterContext } from '@koa/router';
import { execFile } from 'node:child_process';
import * as repo from '@server/repository';
import { readRawText, sendError, sendHtml, sendJson } from '@server/lib/http';
import { flows } from '@server/lib/flowRunner';
import { approvalPage, messagePage } from '@server/approvalPage';
import { desktopOpenUrl } from '@/domain/sessionState';

/** GET /api/flow/approve/:token — 承認ページ（スマホ向けの HTML。推測できないトークン付きの URL だけ） */
export async function showApprovalPage(ctx: RouterContext): Promise<void> {
  const token = ctx.params.token;
  const run = await repo.findRunByApprovalToken(token);
  if (!run) return sendHtml(ctx, 404, messagePage('見つかりません', 'この承認ページは無効です。'));
  const session = await repo.getSession(run.sessionId);
  const dept = (await repo.listDepartments()).find((d) => d.id === run.departmentId);
  sendHtml(ctx, 200, approvalPage({ run, session, department: dept?.name ?? '', token }));
}

/** POST /api/flow/approve/:token/:action — 承認ページの操作：start=開いた / open-mac=Mac の Desktop で開く / complete=完了にする / cancel=取り消す */
export async function handleApprovalAction(ctx: RouterContext): Promise<void> {
  const token = ctx.params.token;
  const run = await repo.findRunByApprovalToken(token);
  if (!run) return sendError(ctx, 404, '見つかりません');
  const open = run.status === 'waiting' || run.status === 'running';
  switch (ctx.params.action) {
    case 'start':
      if (open) await flows.markStarted(run);
      return sendJson(ctx, 200, { ok: true });
    case 'open-mac': {
      const session = await repo.getSession(run.sessionId);
      if (!session?.url || process.platform !== 'darwin') return sendError(ctx, 400, '開けません');
      if (open) await flows.markStarted(run);
      execFile('open', [desktopOpenUrl(session.url)]);
      return sendJson(ctx, 200, { ok: true });
    }
    case 'complete': {
      if (!open) return ctx.redirect(`/api/flow/approve/${encodeURIComponent(token)}`);
      // フォーム（application/x-www-form-urlencoded）の result
      const result = (new URLSearchParams(await readRawText(ctx, 80000)).get('result') ?? '').slice(0, 20000);
      await flows.complete(run, result);
      return sendHtml(ctx, 200, messagePage('完了にしました', '次の工程へ進みます。このページは閉じてかまいません。'));
    }
    case 'cancel':
      if (open) await flows.cancel(run);
      return sendHtml(ctx, 200, messagePage('取り消しました', 'この工程で止めました。'));
    default:
      return sendError(ctx, 404, 'Not Found');
  }
}
