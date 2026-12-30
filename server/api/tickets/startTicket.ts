import type { RouterContext } from '@koa/router';
import * as repo from '@server/repository';
import { doTransition, getIssue, JiraError, listTransitions } from '@server/lib/jiraClient';
import { sessionFor, startUrl } from '@server/lib/startSession';
import { linkOf, ticketOf } from '@server/lib/ticketAccess';
import { inTurn, refresh } from '@server/lib/ticketSync';
import { adfText, attachmentText, onlyMove, ticketFields, toMove, toTicketTask, type TicketConnection, type TicketLink } from '@/domain/ticket';
import { TASK_STEPS_MAX } from '@/domain/taskPlan';
import { targetKind, taskPrompt } from '@/domain/taskWork';
import type { Task, TaskStatus } from '@/domain/types';
import { errorForLog } from '@/domain/secrets';

/** いまのチケット。説明文と添付ファイルの名前は、指示に入れるためにその場で取得し、保存しない */
async function readTicket(c: TicketConnection, link: TicketLink): Promise<Task> {
  const issue = await getIssue(c, link.issueId, [...ticketFields(c), 'description', 'attachment']);
  const text = [...adfText(issue.fields.description)];
  const steps = text.length > TASK_STEPS_MAX ? `${text.slice(0, TASK_STEPS_MAX).join('')}\n…（続きは参照URLの Jira にあります）` : text.join('');
  return { ...toTicketTask(link, issue, c), steps: [steps, attachmentText(issue)].filter(Boolean).join('\n\n') };
}

/** 行き先が1つに決まるときだけ、ステータスを動かす。動かせなければ false */
export async function tryMove(c: TicketConnection, issueId: string, to: TaskStatus): Promise<boolean> {
  try {
    const move = onlyMove((await listTransitions(c, issueId)).map((t) => toMove(t, c.statusMap)), to);
    if (move) await doTransition(c, issueId, move.id);
    return !!move;
  } catch (e) {
    console.warn('[tickets] ステータスを変えられませんでした', e instanceof JiraError ? e.message : errorForLog(e));
    return false;
  }
}

/** GET /api/tickets/:id/prompt — すでにあるセッションに貼り付ける指示 { prompt } */
export async function getTicketPrompt(ctx: RouterContext): Promise<void> {
  const { c, link } = await linkOf(ctx.params.id);
  const task = await readTicket(c, link);
  const session = link.sessionId ? await repo.getSession(link.sessionId) : null;
  ctx.body = { prompt: taskPrompt(task, 'work', { kind: targetKind(task, session ?? undefined) }) };
}

/**
 * POST /api/tickets/:id/start — チケットを Claude に頼む。担当がいなければセッションを1つ発行して紐づけ、まだ始まっていないチケットは進行中にする。
 * moved=false は、進行中にできなかった（候補が無い・いくつもある・入れる項目がある）ので、画面で選んでもらう
 */
export async function startTicket(ctx: RouterContext): Promise<void> {
  await inTurn(async () => {
    const { c, link } = await linkOf(ctx.params.id);
    const ticket = await readTicket(c, link);
    if (ticket.status === 'done') {
      await refresh(c, link.issueId);
      throw new JiraError('Jira で完了しているチケットです', 409, 0);
    }
    const session = await sessionFor(ticket);
    await repo.updateTicketLink(link.id, { sessionId: session.id });
    const openUrl = await startUrl(ticket, session, 'work');
    const moved = ticket.status !== 'todo' || (await tryMove(c, link.issueId, 'doing'));
    await refresh(c, link.issueId);
    const { steps: _steps, ...rest } = ticket;
    ctx.body = { task: (await ticketOf(link.id)) ?? { ...rest, steps: '', sessionId: session.id }, session, openUrl, moved };
  });
}
