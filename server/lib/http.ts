import type { Context } from 'koa';

/** JSON ボディ。壊れた JSON や空のボディは null（ボディパーサーの onError で握りつぶしている） */
export const readJsonBody = (ctx: Context): any => ctx.request.body ?? null;

export function sendJson(ctx: Context, status: number, body: unknown): void {
  ctx.status = status;
  ctx.body = body;
}

export function sendError(ctx: Context, status: number, error: string): void {
  sendJson(ctx, status, { error });
}
