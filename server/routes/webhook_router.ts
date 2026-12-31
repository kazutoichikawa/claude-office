import { Router } from '@koa/router';
import { receiveClaudeCodeHook } from '@server/webhooks/receiveClaudeCodeHook';

/** この Mac の Claude Code のフック。ポートではなく、Unix ソケットだけで受ける（server/lib/hookServer.ts） */
export const hookRouter = new Router({ prefix: '/api' });
hookRouter.post('/hooks', receiveClaudeCodeHook);
