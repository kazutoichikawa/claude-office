import type { Middleware } from 'koa';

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

/** この Mac からだけ使える（スマホの承認のために、サーバーは LAN からも見えている） */
export const localOnly: Middleware = async (ctx, next) => {
  const from = ctx.req.socket.remoteAddress ?? '';
  if (from === '::1' || /^(::ffff:)?127\./.test(from)) return next();
  ctx.status = 403;
  ctx.body = { error: 'この Mac からだけ使えます' };
};

/** アクセスログ（--> 受信 / <-- 応答 ステータス 所要時間） */
export const requestLogger: Middleware = async (ctx, next) => {
  const start = Date.now();
  console.log(`--> ${ctx.method} ${ctx.url}`);
  await next();
  console.log(`<-- ${ctx.method} ${ctx.url} ${ctx.status} ${Date.now() - start}ms`);
};
