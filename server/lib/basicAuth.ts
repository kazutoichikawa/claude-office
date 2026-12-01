import { createHash, timingSafeEqual } from 'node:crypto';
import type { Middleware } from 'koa';

/**
 * 推測できないトークン付きの URL で守られているので、Basic 認証をかけないパス
 * （スマホの承認ページ・工程の Webhook はブラウザやセッションから素の URL で開く）
 */
const PUBLIC_PATHS = [/^\/api\/health$/, /^\/api\/flow\/hook\/[^/]+$/, /^\/api\/flow\/approve\/[^/]+(\/[^/]+)?$/];

const digest = (s: string) => createHash('sha256').update(s).digest();
const sameText = (a: string, b: string) => timingSafeEqual(digest(a), digest(b));

/**
 * BASIC_AUTH_USER / BASIC_AUTH_PASSWORD があれば Basic 認証をかける（クラウドに置くとき用）。
 * 未設定なら何もしない（ローカルの開発はこれまでどおり）。
 * ブラウザは一度入力した認証情報を同じオリジンの fetch / EventSource にも付けるので、画面側の変更は要らない。
 */
export function basicAuth(): Middleware {
  const user = process.env.BASIC_AUTH_USER?.trim();
  const password = process.env.BASIC_AUTH_PASSWORD;
  if (!user || !password) return (_ctx, next) => next();

  return async (ctx, next) => {
    if (PUBLIC_PATHS.some((re) => re.test(ctx.path))) return next();
    const [scheme, encoded] = (ctx.get('authorization') || '').split(' ');
    if (scheme?.toLowerCase() === 'basic' && encoded) {
      const decoded = Buffer.from(encoded, 'base64').toString('utf8');
      const i = decoded.indexOf(':');
      if (i >= 0 && sameText(decoded.slice(0, i), user) && sameText(decoded.slice(i + 1), password)) return next();
    }
    ctx.status = 401;
    ctx.set('WWW-Authenticate', 'Basic realm="claude-company", charset="UTF-8"');
    ctx.body = { error: 'unauthorized' };
  };
}
