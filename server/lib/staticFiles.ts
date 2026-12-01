import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import type { Middleware } from 'koa';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

async function isFile(p: string): Promise<boolean> {
  try {
    return (await stat(p)).isFile();
  } catch {
    return false;
  }
}

/**
 * ビルドした画面（vite build の dist/）を配る。/api 以外の GET / HEAD で、
 * ファイルが無ければ index.html を返す。本番（1つのコンテナで API と画面を出す）用で、開発中は Vite が配る。
 */
export function serveStatic(rootDir: string): Middleware {
  const root = path.resolve(rootDir);
  return async (ctx, next) => {
    if ((ctx.method !== 'GET' && ctx.method !== 'HEAD') || ctx.path === '/api' || ctx.path.startsWith('/api/')) {
      return next();
    }
    let rel: string;
    try {
      rel = decodeURIComponent(ctx.path);
    } catch {
      return next();
    }
    let file = path.join(root, rel);
    if (file !== root && !file.startsWith(root + path.sep)) return next(); // ../ で外に出るのを防ぐ
    if (!(await isFile(file))) file = path.join(root, 'index.html');
    if (!(await isFile(file))) return next();

    ctx.type = TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream';
    // ファイル名にハッシュが付く assets/ は長くキャッシュ、index.html は毎回確認
    ctx.set('Cache-Control', rel.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache');
    ctx.status = 200;
    ctx.length = (await stat(file)).size;
    if (ctx.method === 'GET') ctx.body = createReadStream(file);
  };
}
