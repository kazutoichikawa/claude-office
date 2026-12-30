import type { RouterContext } from '@koa/router';
import { readRawText, sendError, sendJson } from '@server/lib/http';
import { flows } from '@server/lib/flowRunner';

/**
 * POST /api/flow/hook/:token — 工程の完了を知らせる Webhook（同じ Wi-Fi のセッションから叩く）。
 * 本文（text、または JSON の { result }）を結果として、その工程を完了にして次の工程へ渡す
 */
export async function receiveFlowHook(ctx: RouterContext): Promise<void> {
  // JSON で { result } が来たらその文字、それ以外（text/plain や別の形の JSON）は本文をそのまま
  const parsed: unknown = ctx.is('application/json') ? ctx.request.body : undefined;
  const result =
    parsed && typeof parsed === 'object' && typeof (parsed as { result?: unknown }).result === 'string'
      ? (parsed as { result: string }).result.slice(0, 20000)
      : await readRawText(ctx);
  const res = await flows.completeFromWebhook(ctx.params.token, result);
  if (res === 'not-found') return sendError(ctx, 404, 'この Webhook の工程が見つかりません');
  if (res === 'busy') return sendError(ctx, 409, 'この工程はアプリが実行中です');
  sendJson(ctx, 200, { ok: true });
}
