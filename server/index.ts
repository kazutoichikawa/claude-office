import Koa from 'koa';
import { bodyParser } from '@koa/bodyparser';
import { redactedUrl } from './db/client';
import { errorHandler, requestLogger } from './lib/middleware';
import { router } from './router';

const app = new Koa();

app.use(requestLogger);
app.use(errorHandler);
// 壊れた JSON でも 400 にせず、ハンドラ側で null として扱う（フックを止めないため）
app.use(bodyParser({ enableTypes: ['json'], onError: () => {} }));
app.use(router.routes());
app.use(router.allowedMethods());

const port = Number(process.env.API_PORT ?? 8787);
app.listen(port, () => {
  console.log(`[api] http://localhost:${port}/api  (db: ${redactedUrl()})`);
});
