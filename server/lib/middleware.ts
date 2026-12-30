import type { Middleware } from 'koa';
import { isKey, KEY_HEADER } from '@server/lib/localKey';
import { isLocalAccess, isOpenRoute } from '@/domain/localAccess';
import { errorForLog, maskUrl } from '@/domain/secrets';

/** 例外を JSON { error } にする。画面に出してよいもの（expose）以外は、中身を伏せる */
export const errorHandler: Middleware = async (ctx, next) => {
  try {
    await next();
  } catch (err) {
    console.error(errorForLog(err));
    const e = err as { status?: number; expose?: boolean; message?: string };
    const shown = e.status && e.expose;
    ctx.status = shown ? (e.status as number) : 500;
    ctx.body = { error: shown ? e.message : 'サーバーでエラーが起きました。くわしくはサーバーのログを見てください' };
  }
};

/** この Mac からだけ使える */
export const localOnly: Middleware = async (ctx, next) => {
  const { host, origin } = ctx.req.headers;
  if (isLocalAccess({ remoteAddress: ctx.req.socket.remoteAddress, host, origin })) return next();
  ctx.status = 403;
  ctx.body = { error: 'この Mac からだけ使えます' };
};

/** 鍵が要る。画面のサーバー（vite.config.ts）が付ける */
export const requireKey: Middleware = async (ctx, next) => {
  if (isOpenRoute(ctx.method, ctx.path) || isKey(ctx.req.headers[KEY_HEADER])) return next();
  ctx.status = 401;
  ctx.body = { error: '画面（オフィス）から使ってください' };
};

/** よそのサイトの枠の中に出させない（重ねた画面で、気づかずに押させるのを防ぐ） */
export const noFraming: Middleware = async (ctx, next) => {
  ctx.set('X-Frame-Options', 'DENY');
  ctx.set('Content-Security-Policy', "frame-ancestors 'none'");
  await next();
};

/** アクセスログ（--> 受信 / <-- 応答 ステータス 所要時間） */
export const requestLogger: Middleware = async (ctx, next) => {
  const start = Date.now();
  const url = maskUrl(ctx.url);
  console.log(`--> ${ctx.method} ${url}`);
  await next();
  console.log(`<-- ${ctx.method} ${url} ${ctx.status} ${Date.now() - start}ms`);
};
