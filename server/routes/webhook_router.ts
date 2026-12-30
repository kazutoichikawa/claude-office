import { Router } from '@koa/router';
import { receiveClaudeCodeHook } from '@server/webhooks/receiveClaudeCodeHook';
import { receiveFlowHook } from '@server/webhooks/receiveFlowHook';

/** フローの工程のセッションから呼ばれる Webhook（推測できないトークン付きの URL だけ） */
export const webhookRouter = new Router();
webhookRouter.post('/flow/hook/:token', receiveFlowHook);

/** この Mac の Claude Code のフック。ポートではなく、Unix ソケットだけで受ける（server/lib/hookServer.ts） */
export const hookRouter = new Router({ prefix: '/api' });
hookRouter.post('/hooks', receiveClaudeCodeHook);
