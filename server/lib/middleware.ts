import type { Middleware } from 'koa';
import { isLocalAccess } from '@/domain/localAccess';
import { maskUrl } from '@/domain/secrets';

/** 例外を 500 の JSON { error } にする */
export const errorHandler: Middleware = async (ctx, next) => {
  try {
    await next();
  } catch (err) {
    console.error(err);
    const e = err as { status?: number; expose?: boolean; message?: string };
    ctx.status = e.status && e.expose ? e.status : 500;
    ctx.body = { error: e.message ?? String(err) };
  }
};

/** この Mac からだけ使える */
export const localOnly: Middleware = async (ctx, next) => {
  const { host, origin } = ctx.req.headers;
  if (isLocalAccess({ remoteAddress: ctx.req.socket.remoteAddress, host, origin })) return next();
  ctx.status = 403;
  ctx.body = { error: 'この Mac からだけ使えます' };
};

/** アクセスログ（--> 受信 / <-- 応答 ステータス 所要時間） */
export const requestLogger: Middleware = async (ctx, next) => {
  const start = Date.now();
  const url = maskUrl(ctx.url);
  console.log(`--> ${ctx.method} ${url}`);
  await next();
  console.log(`<-- ${ctx.method} ${url} ${ctx.status} ${Date.now() - start}ms`);
};
