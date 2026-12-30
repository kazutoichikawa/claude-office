import { Router } from '@koa/router';
import { apiRouter } from '@server/routes/api_router';
import { webhookRouter } from '@server/routes/webhook_router';

/** 親ルーター。/api の下に API と Webhook をまとめる */
export const router = new Router({ prefix: '/api' });

router.use(apiRouter.routes(), apiRouter.allowedMethods());
router.use(webhookRouter.routes(), webhookRouter.allowedMethods());
