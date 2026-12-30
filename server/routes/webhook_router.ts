import { Router } from '@koa/router';
import { receiveClaudeCodeHook } from '@server/webhooks/receiveClaudeCodeHook';
import { receiveFlowHook } from '@server/webhooks/receiveFlowHook';

/** この Mac の Claude Code のフックと、フローの工程のセッションから呼ばれる Webhook */
export const webhookRouter = new Router();

webhookRouter
  .post('/hooks', receiveClaudeCodeHook)
  // フローの工程の完了（推測できないトークン付きの URL だけ）
  .post('/flow/hook/:token', receiveFlowHook);
