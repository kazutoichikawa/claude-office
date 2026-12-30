import type { RouterContext } from '@koa/router';
import * as repo from '@server/repository';
import { readJsonBody, sendError } from '@server/lib/http';
import { deleteIssue, doTransition, editIssue, JiraError, listTransitions } from '@server/lib/jiraClient';
import { linkOf, ticketOf } from '@server/lib/ticketAccess';
import { closeLink, forgetIssue, inTurn, refresh, syncTickets, ticketList } from '@server/lib/ticketSync';
import { toMove, validateTicketPatch } from '@/domain/ticket';

/** GET /api/tickets — 取得済みのチケットと、取得の様子（Jira には問い合わせない） */
export async function listTickets(ctx: RouterContext): Promise<void> {
  ctx.body = await ticketList();
}

/** POST /api/tickets/sync — いますぐ取得する */
export async function syncNow(ctx: RouterContext): Promise<void> {
  await syncTickets();
  ctx.body = await ticketList();
}

/** PATCH /api/tickets/:id — 件名・日程（Jira）と種別（紐付け）を、送った項目だけ変える { title?, startDate?, endDate?, kind? } → { ticket } */
export async function updateTicket(ctx: RouterContext): Promise<void> {
  const check = validateTicketPatch(readJsonBody(ctx));
  if (!check.ok) return sendError(ctx, 400, check.error);
  const { title, kind, startDate, endDate } = check.value;
  await inTurn(async () => {
    const { c, link } = await linkOf(ctx.params.id);
    const fields: Record<string, unknown> = {
      ...(title === undefined ? {} : { summary: title }),
      ...(endDate === undefined ? {} : { duedate: endDate, ...(c.startDateFieldId ? { [c.startDateFieldId]: startDate } : {}) }),
    };
    if (Object.keys(fields).length) await editIssue(c, link.issueId, fields);
    if (kind) await repo.updateTicketLink(link.id, { kind });
    if (Object.keys(fields).length) await refresh(link.issueId);
    ctx.body = { ticket: await ticketOf(link.id) };
  });
}

/** DELETE /api/tickets/:id — Jira のチケットを消す（元に戻せない）。サブタスクがあれば消さない */
export async function deleteTicket(ctx: RouterContext): Promise<void> {
  await inTurn(async () => {
    const { c, link } = await linkOf(ctx.params.id);
    try {
      await deleteIssue(c, link.issueId);
    } catch (e) {
      // Jira で先に消えていた
      if (!(e instanceof JiraError && e.jiraStatus === 404)) {
        if (e instanceof JiraError && e.jiraStatus === 400) throw new JiraError(`${e.message}（サブタスクのあるチケットは、このアプリからは消せません）`, 409, 400);
        throw e;
      }
    }
    forgetIssue(link.issueId);
    await closeLink(link.id);
    await refresh();
  });
  ctx.status = 204;
}

/** GET /api/tickets/:id/transitions — いま選べるステータス */
export async function listMoves(ctx: RouterContext): Promise<void> {
  const { c, link } = await linkOf(ctx.params.id);
  ctx.body = (await listTransitions(c, link.issueId)).map(toMove);
}

/** POST /api/tickets/:id/transitions — ステータスを変える { moveId } → { ticket }。完了すると紐付けが消え、ticket は null */
export async function moveTicket(ctx: RouterContext): Promise<void> {
  const moveId = readJsonBody(ctx)?.moveId;
  if (typeof moveId !== 'string' || !moveId) return sendError(ctx, 400, 'ステータスを選んでください');
  await inTurn(async () => {
    const { c, link } = await linkOf(ctx.params.id);
    await doTransition(c, link.issueId, moveId);
    await refresh(link.issueId);
    ctx.body = { ticket: await ticketOf(link.id) };
  });
}
