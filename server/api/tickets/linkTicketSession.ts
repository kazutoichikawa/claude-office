import type { RouterContext } from '@koa/router';
import * as repo from '@server/repository';
import { readJsonBody, sendError } from '@server/lib/http';
import { linkTaskUrl } from '@server/lib/linkTaskUrl';
import { linkOf, ticketOf } from '@server/lib/ticketAccess';
import { inTurn } from '@server/lib/ticketSync';
import { parseClaudeUrl } from '@/domain/rules';
import { kindOfUrl, type TaskLink } from '@/domain/taskWork';

/** PUT /api/tickets/:id/claude-session — チケットの担当に、すでにあるセッションを紐づける { url }。担当がいなければ作り、種別は URL の種類に合わせる。Jira は変えない */
export async function linkTicketSession(ctx: RouterContext): Promise<void> {
  const check = parseClaudeUrl(readJsonBody(ctx)?.url);
  if (!check.ok) return sendError(ctx, 400, check.error);
  await inTurn(async () => {
    const { link } = await linkOf(ctx.params.id);
    const ticket = await ticketOf(link.id);
    if (!ticket) return sendError(ctx, 404, 'チケットが見つかりません');
    const session = await linkTaskUrl(ticket, check.url);
    if (typeof session === 'string') return sendError(ctx, 409, session);
    const kind = kindOfUrl(check.url) ?? ticket.kind;
    await repo.updateTicketLink(link.id, { sessionId: session.id, kind });
    ctx.body = { task: (await ticketOf(link.id)) ?? { ...ticket, sessionId: session.id, kind }, session } satisfies TaskLink;
  });
}
