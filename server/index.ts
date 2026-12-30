import Koa from 'koa';
import { bodyParser } from '@koa/bodyparser';
import { redactedUrl } from './db/client';
import * as repo from './repository';
import { errorHandler, requestLogger } from './lib/middleware';
import { watchDesktopRemoved } from './lib/desktopRemoved';
import { watchUnread } from './lib/unread';
import { router } from './router';

const app = new Koa();

app.use(requestLogger);
app.use(errorHandler);
// 壊れた JSON でも 400 にせず、ハンドラ側で null として扱う（フックを止めないため）
app.use(bodyParser({ enableTypes: ['json'], onError: () => {} }));
app.use(router.routes());
app.use(router.allowedMethods());

const port = Number(process.env.API_PORT ?? 8787);
// 前回のサーバーで実行中のまま残ったフローの工程（アプリが裏で動かしていたもの）は失敗にする
void repo.failStaleFlowRuns().catch((e) => console.error('[flow] 中断した記録の整理に失敗しました', e));
watchUnread();
watchDesktopRemoved();
app.listen(port, () => {
  console.log(`[api] http://localhost:${port}/api  (db: ${redactedUrl()})`);
});
