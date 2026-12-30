import type { RouterContext } from '@koa/router';
import { listHookCandidates } from '@server/lib/hookLog';

/** GET /api/hooks/candidates — 連携先として選べる Claude Code のセッション（直近にフックを送ってきたもの） */
export async function listClaudeCodeCandidates(ctx: RouterContext): Promise<void> {
  ctx.body = listHookCandidates();
}
