import Koa from 'koa';
import { bodyParser } from '@koa/bodyparser';
import { redactedUrl } from './db/client';
import * as repo from './repository';
import { basicAuth } from './lib/basicAuth';
import { errorHandler, requestLogger } from './lib/middleware';
import { serveStatic } from './lib/staticFiles';
import { router } from './router';

const app = new Koa();

app.use(requestLogger);
app.use(errorHandler);
// クラウドに置くときだけ（BASIC_AUTH_USER / BASIC_AUTH_PASSWORD があるとき）Basic 認証
app.use(basicAuth());
// 本番（Docker）ではビルドした画面も同じサーバーから配る。開発中は Vite が配るので未設定
if (process.env.STATIC_DIR) app.use(serveStatic(process.env.STATIC_DIR));
// 壊れた JSON でも 400 にせず、ハンドラ側で null として扱う（フックを止めないため）
app.use(bodyParser({ enableTypes: ['json'], onError: () => {} }));
app.use(router.routes());
app.use(router.allowedMethods());

// Cloud Run は PORT を渡してくる
const port = Number(process.env.PORT ?? process.env.API_PORT ?? 8787);
// 前回のサーバーで実行中のまま残ったフローの工程（アプリが裏で動かしていたもの）は失敗にする
void repo.failStaleFlowRuns().catch((e) => console.error('[flow] 中断した記録の整理に失敗しました', e));
app.listen(port, () => {
  console.log(`[api] http://localhost:${port}/api  (db: ${redactedUrl()})`);
});
