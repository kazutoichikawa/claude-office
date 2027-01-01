import type { RouterContext } from '@koa/router';
import * as repo from '@server/repository';
import { readJsonBody, sendError } from '@server/lib/http';
import { deleteIssue, doTransition, editIssue, getIssue, JiraError, listTransitions } from '@server/lib/jiraClient';
import { linkOf, ticketOf } from '@server/lib/ticketAccess';
import { closeLink, forgetIssue, inTurn, refresh, syncTickets, ticketList } from '@server/lib/ticketSync';
import { subtasksOf, toMove, validateTicketPatch, type TicketConnection } from '@/domain/ticket';

/** GET /api/tickets — 取得済みのチケットと、取得の様子（Jira には問い合わせない） */
export async function listTickets(ctx: RouterContext): Promise<void> {
  ctx.body = await ticketList();
}

/** POST /api/tickets/sync — いますぐ取得する */
export async function syncNow(ctx: RouterContext): Promise<void> {
  await syncTickets();
  ctx.body = await ticketList();
}

/** Jira のチケットを変える。編集画面に開始日の項目が無いスペースでは、開始日を除いて送り直す（除いたら true） */
async function editWithoutStart(c: TicketConnection, issueId: string, fields: Record<string, unknown>): Promise<boolean> {
  try {
    await editIssue(c, issueId, fields);
    return false;
  } catch (e) {
    const startId = c.startDateFieldId;
    const onlyStart = startId !== null && e instanceof JiraError && e.jiraStatus === 400 && e.fields.length > 0 && e.fields.every((f) => f === startId);
    if (!onlyStart || !(startId in fields)) throw e;
    const { [startId]: _start, ...rest } = fields;
    await editIssue(c, issueId, rest);
    return true;
  }
}

/**
 * PATCH /api/tickets/:id — 件名・日程（Jira）と種別（紐付け）を、送った項目だけ変える { title?, startDate?, endDate?, kind? } → { ticket, startSkipped }。
 * startSkipped=true は、開始日だけ変えられなかった
 */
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
    const skipped = Object.keys(fields).length > 0 && (await editWithoutStart(c, link.issueId, fields));
    if (kind) await repo.updateTicketLink(link.id, { kind });
    if (Object.keys(fields).length) await refresh(c, link.issueId);
    // 1日だけの日程なら、期限だけでも同じになる
    ctx.body = { ticket: await ticketOf(link.id), startSkipped: skipped && startDate !== endDate };
  });
}

const fetchSubtasks = async (c: TicketConnection, issueId: string) => subtasksOf(await getIssue(c, issueId, ['subtasks']));

/** GET /api/tickets/:id/subtasks — 一緒に消えるサブタスク（削除の確認に出す） */
export async function listSubtasks(ctx: RouterContext): Promise<void> {
  const { c, link } = await linkOf(ctx.params.id);
  ctx.body = await fetchSubtasks(c, link.issueId);
}

/**
 * DELETE /api/tickets/:id?subtasks=ID,ID — Jira のチケットを、サブタスクごと消す（元に戻せない）。
 * subtasks は画面で確認したサブタスク。いまの Jira と違えば、何も消さずに 409
 */
export async function deleteTicket(ctx: RouterContext): Promise<void> {
  const confirmed = String(ctx.query.subtasks ?? '').split(',').filter(Boolean);
  const changed = () => new JiraError('確認していないサブタスクがあるか、サブタスクが変わっています。画面を開き直して確かめてください。それでも消せなければ、Jira で消してください', 409, 0);
  await inTurn(async () => {
    const { c, link } = await linkOf(ctx.params.id);
    let gone = [link.issueId];
    try {
      const subtasks = (await fetchSubtasks(c, link.issueId)).map((s) => s.id);
      if (subtasks.length !== confirmed.length || subtasks.some((id) => !confirmed.includes(id))) throw changed();
      await deleteIssue(c, link.issueId, subtasks.length > 0);
      gone = [link.issueId, ...subtasks];
    } catch (e) {
      // 確かめた直後にサブタスクが足された
      if (e instanceof JiraError && e.jiraStatus === 400) throw changed();
      // 404 は、Jira で先に消えていた
      if (!(e instanceof JiraError && e.jiraStatus === 404)) throw e;
    }
    for (const id of gone) forgetIssue(c.id, id);
    for (const l of await repo.listTicketLinks()) if (l.connectionId === c.id && gone.includes(l.issueId)) await closeLink(l.id);
    await refresh(c);
  });
  ctx.status = 204;
}

/** GET /api/tickets/:id/transitions — いま選べるステータス */
export async function listMoves(ctx: RouterContext): Promise<void> {
  const { c, link } = await linkOf(ctx.params.id);
  ctx.body = (await listTransitions(c, link.issueId)).map((t) => toMove(t, c.statusMap));
}

/** POST /api/tickets/:id/transitions — ステータスを変える { moveId } → { ticket }。完了すると紐付けが消え、ticket は null */
export async function moveTicket(ctx: RouterContext): Promise<void> {
  const moveId = readJsonBody(ctx)?.moveId;
  if (typeof moveId !== 'string' || !moveId) return sendError(ctx, 400, 'ステータスを選んでください');
  await inTurn(async () => {
    const { c, link } = await linkOf(ctx.params.id);
    await doTransition(c, link.issueId, moveId);
    await refresh(c, link.issueId);
    ctx.body = { ticket: await ticketOf(link.id) };
  });
}
