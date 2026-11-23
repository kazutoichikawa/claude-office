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

