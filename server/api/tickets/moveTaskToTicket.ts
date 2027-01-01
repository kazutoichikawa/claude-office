import { openAsBlob } from 'node:fs';
import type { RouterContext } from '@koa/router';
import * as repo from '@server/repository';
import { tryMove } from '@server/api/tickets/startTicket';
import { placeFields } from '@server/api/tickets/ticketParents';
import { readJsonBody, sendError } from '@server/lib/http';
import { addAttachment, createIssue, deleteIssue, JiraError } from '@server/lib/jiraClient';
import { connection, ticketOf } from '@server/lib/ticketAccess';
import { removeTaskFolder } from '@server/lib/taskFiles';
import { publish } from '@server/lib/liveEvents';
import { inTurn, refresh } from '@server/lib/ticketSync';
import { taskDescription, type TicketConnection } from '@/domain/ticket';
import type { Task } from '@/domain/types';
import { errorForLog } from '@/domain/secrets';

/** チケットを作る。place は種類と親。作成画面に日付の項目が無いスペースでは、日付を付けずに作る（期間は説明文にも書いてある） */
async function create(c: TicketConnection, task: Task, place: Record<string, unknown>): Promise<{ id: string; key: string; dated: boolean }> {
  const base = {
    project: { id: c.spaceId },
    ...place,
    summary: task.title,
    description: taskDescription(task),
    assignee: { accountId: c.accountId },
  };
  const dates: Record<string, unknown> = task.endDate ? { duedate: task.endDate, ...(c.startDateFieldId ? { [c.startDateFieldId]: task.startDate } : {}) } : {};
  try {
    return { ...(await createIssue(c, { ...base, ...dates })), dated: true };
  } catch (e) {
    const onlyDates = e instanceof JiraError && e.jiraStatus === 400 && e.fields.length > 0 && e.fields.every((f) => f in dates);
    if (!onlyDates) throw e;
    return { ...(await createIssue(c, base)), dated: false };
  }
}

/** 参照資料を、チケットを作る前にすべて開いておく（読めないものがあれば、何も作らずにやめる） */
const openFiles = (task: Task) =>
  Promise.all(
    task.files.map(async (f) => {
      try {
        return { id: f.id, name: f.name, data: await openAsBlob(f.path) };
      } catch {
        // openAsBlob は、ファイルが無いとその場で投げる（.catch では受けられない）
        throw new JiraError(`参照資料「${f.name}」を読めませんでした。外すか、付け直してから移してください`, 409, 0);
      }
    }),
  );

/** 移すのをやめて、いま作ったチケットを取り消す。タスクと参照資料はそのまま残る */
async function cancel(c: TicketConnection, issue: { id: string; key: string }, why: string): Promise<never> {
  const removed = await deleteIssue(c, issue.id).then(
    () => true,
    (e: unknown) => {
      console.error('[tickets] 作りかけのチケットを消せませんでした', issue.key, errorForLog(e));
      return false;
    },
  );
  const rest = removed ? '' : `。作りかけの ${issue.key} が Jira に残っているので、手で削除してください`;
  throw new JiraError(`${why}。タスクは移さずに残しました${rest}`, 409, 0);
}

/**
 * POST /api/tasks/:id/move-to-ticket — タスクを Jira に移す { connectionId（スペースが1つなら省ける）, issueTypeId（省くと設定の種類）, parentId（サブタスクなら要る） } → { ticket, key, dated }。
 * チケットを作り、参照資料をすべて添付できたら、タスクは紐付けに置き換わる（この Mac の資料の写しも消す）
 */
export async function moveTaskToTicket(ctx: RouterContext): Promise<void> {
  const { connectionId, issueTypeId, parentId } = readJsonBody(ctx) ?? {};
  // 順番に行うので、続けて押されても2つめは「見つかりません」になる
  await inTurn(async () => {
    const c = await connection(typeof connectionId === 'string' ? connectionId : undefined);
    const task = await repo.getTask(ctx.params.id);
    if (!task) return sendError(ctx, 404, 'タスクが見つかりません');
    if (task.status === 'done') return sendError(ctx, 409, '完了したタスクは移せません');
    const place = await placeFields(c, issueTypeId, parentId);
    const files = await openFiles(task);
    const { dated, ...issue } = await create(c, task, place);
    try {
      for (const f of files) await addAttachment(c, issue.id, f.name, f.data);
    } catch (e) {
      return cancel(c, issue, e instanceof JiraError ? e.message : '参照資料を添付できませんでした');
    }
    let link: Awaited<ReturnType<typeof repo.replaceTaskWithLink>>;
    try {
      link = await repo.replaceTaskWithLink(task.id, c.id, issue, files.map((f) => f.id));
    } catch (e) {
      console.error('[tickets] 作ったチケットを紐付けられませんでした', issue.key, errorForLog(e));
      throw new JiraError(`Jira に ${issue.key} を作りましたが、このアプリのタスクを置き換えられませんでした。もう一度移すと二重になるので、タスクを手で削除してください`, 500, 0);
    }
    if (link === 'files-changed') return cancel(c, issue, '移しているあいだに参照資料が足されました');
    publish({ type: 'task-moved', from: task.id, to: link.id }); // チケットの一覧が届く前に、入れ替わりだと分かるようにする
    await removeTaskFolder(task.id).catch((e) => console.error('[tickets] 移したタスクの資料の写しを消せませんでした', errorForLog(e)));
    // 進めていたタスクは、チケットも進行中にする
    if (task.status === 'doing' || task.status === 'review') await tryMove(c, issue.id, 'doing');
    await refresh(c, issue.id);
    ctx.body = { ticket: await ticketOf(link.id), key: issue.key, dated };
  });
}
