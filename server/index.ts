import Koa from 'koa';
import { bodyParser } from '@koa/bodyparser';
import { redactedUrl } from '@server/db/client';
import * as repo from '@server/repository';
import { errorHandler, requestLogger } from '@server/lib/middleware';
import { watchTickets } from '@server/lib/ticketSync';
import { watchUnread } from '@server/lib/unread';
import { watchSteps } from '@server/lib/watchSteps';
import { router } from '@server/router';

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
watchSteps();
watchTickets();
app.listen(port, () => {
  console.log(`[api] http://localhost:${port}/api  (db: ${redactedUrl()})`);
});
