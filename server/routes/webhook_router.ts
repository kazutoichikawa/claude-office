import { Router } from '@koa/router';
import { receiveClaudeCodeHook } from '../webhooks/receiveClaudeCodeHook';

/** 外部（Claude Code のフックなど）から呼ばれる Webhook */
export const webhookRouter = new Router();

webhookRouter.post('/hooks', receiveClaudeCodeHook);
