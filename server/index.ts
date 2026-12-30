import Koa from 'koa';
import { bodyParser } from '@koa/bodyparser';
import { redactedUrl } from '@server/db/client';
import * as repo from '@server/repository';
import { listenForHooks } from '@server/lib/hookServer';
import { errorHandler, localOnly, noFraming, requestLogger, requireKey } from '@server/lib/middleware';
import { watchTickets } from '@server/lib/ticketSync';
import { watchUnread } from '@server/lib/unread';
import { watchSteps } from '@server/lib/watchSteps';
import { router } from '@server/router';
import { errorForLog } from '@/domain/secrets';

const app = new Koa();

app.use(requestLogger);
app.use(errorHandler);
app.use(noFraming);
app.use(localOnly);
app.use(requireKey);
// 壊れた JSON でも 400 にせず、ハンドラ側で null として扱う（フックを止めないため）
app.use(bodyParser({ enableTypes: ['json'], onError: () => {} }));
app.use(router.routes());
app.use(router.allowedMethods());

const port = Number(process.env.API_PORT ?? 8787);
// 前回のサーバーで実行中のまま残ったフローの工程（アプリが裏で動かしていたもの）は失敗にする
void repo.failStaleFlowRuns().catch((e) => console.error('[flow] 中断した記録の整理に失敗しました', errorForLog(e)));
watchUnread();
watchSteps();
watchTickets();
// この Mac の中だけで待ち受ける（localhost は IPv4 と IPv6 のどちらにもなるので、両方）
app.listen(port, '127.0.0.1', () => {
  console.log(`[api] http://localhost:${port}/api  (db: ${redactedUrl()})`);
  listenForHooks(); // ポートを取れたサーバーだけが受ける（2つ起動しても、動いているほうのソケットを奪わない）
});
app.listen(port, '::1').on('error', (e: NodeJS.ErrnoException) => {
  if (e.code !== 'EADDRNOTAVAIL') throw e; // IPv6 の無い環境では IPv4 だけで動かす
});
