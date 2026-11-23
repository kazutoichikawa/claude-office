import type { Context } from 'koa';

/** JSON ボディ（オブジェクトのときだけ）。壊れた JSON・空のボディ・配列などは null（ボディパーサーの onError で握りつぶしている） */
export const readJsonBody = (ctx: Context): Record<string, unknown> | null => {
  const body: unknown = ctx.request.body;
  return body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
};

export function sendJson(ctx: Context, status: number, body: unknown): void {
  ctx.status = status;
  ctx.body = body;
}

export function sendError(ctx: Context, status: number, error: string): void {
  sendJson(ctx, status, { error });
}

/**
 * 本文をそのまま文字で読む（JSON 以外の text/plain・フォームの経路用）。
 * JSON はボディパーサーが先に読むので、そのときは JSON を文字に戻して返す。上限を超えた分は捨てる
 */
export async function readRawText(ctx: Context, limit = 20000): Promise<string> {
  // ボディパーサーは JSON 以外のときも ctx.request.body に {} を入れるので、JSON のときだけ読み取り済みの値を使う
  if (ctx.is('application/json')) {
    const parsed: unknown = ctx.request.body;
    return (typeof parsed === 'string' ? parsed : JSON.stringify(parsed ?? null)).slice(0, limit);
  }
  let text = '';
  for await (const chunk of ctx.req) {
    text += typeof chunk === 'string' ? chunk : (chunk as Buffer).toString('utf8');
    if (text.length > limit * 4) break;
  }
  return text.slice(0, limit);
}

export function sendHtml(ctx: Context, status: number, html: string): void {
  ctx.status = status;
  ctx.type = 'html';
  ctx.body = html;
}
