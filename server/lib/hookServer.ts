import { chmodSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import Koa from 'koa';
import { bodyParser } from '@koa/bodyparser';
import { HOOK_SOCKET } from '@server/lib/localKey';
import { errorHandler, requestLogger } from '@server/lib/middleware';
import { hookRouter } from '@server/routes/webhook_router';

/**
 * Claude Code のフックは、自分だけが開けるフォルダの Unix ソケットで受ける。
 * フックには会話やツールの中身が入るので、ポートで受けると、先にそのポートを使ったほかのプログラムに渡ってしまう。
 * 偽のフックで作業フォルダなどを書き換えられるのも防ぐ
 */
export function listenForHooks(): void {
  const app = new Koa();
  app.use(requestLogger);
  app.use(errorHandler);
  app.use(bodyParser({ enableTypes: ['json'], onError: () => {} }));
  app.use(hookRouter.routes());
  rmSync(HOOK_SOCKET, { force: true }); // 前回のサーバーが残したもの
  createServer(app.callback()).listen(HOOK_SOCKET, () => {
    chmodSync(HOOK_SOCKET, 0o600);
    console.log(`[hooks] ${HOOK_SOCKET}`);
  });
}
