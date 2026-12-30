import { Router } from '@koa/router';
import { receiveClaudeCodeHook } from '@server/webhooks/receiveClaudeCodeHook';
import { receiveFlowHook } from '@server/webhooks/receiveFlowHook';
import { handleApprovalAction, showApprovalPage } from '@server/webhooks/approval';

/** 外部（Claude Code のフック・フローの工程のセッション・スマホの承認ページ）から呼ばれる Webhook */
export const webhookRouter = new Router();

webhookRouter
  .post('/hooks', receiveClaudeCodeHook)
  // フローの工程の完了（同じ Wi-Fi のセッションから叩く。推測できないトークン付きの URL だけ）
  .post('/flow/hook/:token', receiveFlowHook)
  // スマホの承認ページ
  .get('/flow/approve/:token', showApprovalPage)
  .post('/flow/approve/:token/:action', handleApprovalAction);
