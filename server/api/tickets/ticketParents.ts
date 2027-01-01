import type { RouterContext } from '@koa/router';
import { createTypes, getIssue, JiraError, searchFirst } from '@server/lib/jiraClient';
import { connection } from '@server/lib/ticketAccess';
import { keyInSpace, levelOf, parentJql, parentTypeIds, type JiraIssue, type JiraTypeMeta, type TicketConnection, type TicketParentOption, type TicketTypes } from '@/domain/ticket';

/** タスクを Jira に移すときに選ぶ、チケットの種類と親 */

/** 一度に出す親の候補の数（出ないものは、言葉か番号で絞ってもらう） */
const PARENTS_AT_ONCE = 50;
const FIELDS = ['summary', 'status', 'project', 'issuetype'];

const pickType = (types: JiraTypeMeta[], id: unknown): JiraTypeMeta => {
  const type = types.find((t) => t.id === id);
  if (!type) throw new JiraError('チケットの種類を選び直してください', 400, 0);
  return type;
};

/** 親にできるか（同じスペースで、すぐ上の階層） */
const fits = (i: JiraIssue, c: TicketConnection, typeIds: string[]) => i.fields.project?.id === c.spaceId && typeIds.includes(i.fields.issuetype?.id ?? '');

/** 無ければ null */
async function find(c: TicketConnection, idOrKey: string): Promise<JiraIssue | null> {
  try {
    return await getIssue(c, idOrKey, FIELDS);
  } catch (e) {
    if (e instanceof JiraError && e.jiraStatus === 404) return null;
    throw e;
  }
}

/** GET /api/ticket-connections/:id/issue-types — そのスペースで作れる種類（階層付き）と、設定で選んだ種類 { types, firstId } */
export async function listIssueTypes(ctx: RouterContext): Promise<void> {
  const c = await connection(ctx.params.id);
  const types = (await createTypes(c, c.spaceKey)).map((t) => ({ id: t.id, name: t.name, level: levelOf(t) }));
  ctx.body = { types, firstId: c.issueTypeId } satisfies TicketTypes;
}

/** GET /api/ticket-connections/:id/parents?issueTypeId=&q= — その種類の親にできるチケット（担当は問わない）。q は件名の言葉か番号。完了したものは、番号のときだけ出る */
export async function listParents(ctx: RouterContext): Promise<void> {
  const c = await connection(ctx.params.id);
  const types = await createTypes(c, c.spaceKey);
  const typeIds = parentTypeIds(types, levelOf(pickType(types, ctx.query.issueTypeId)));
  if (!typeIds.length) {
    ctx.body = [];
    return;
  }
  const text = String(ctx.query.q ?? '').slice(0, 200);
  const key = keyInSpace(c.spaceKey, text);
  const [byKey, found] = await Promise.all([key ? find(c, key) : null, searchFirst(c, parentJql(c.spaceId, typeIds, text), FIELDS, PARENTS_AT_ONCE)]);
  const list = new Map([...(byKey ? [byKey] : []), ...found].filter((i) => fits(i, c, typeIds)).map((i) => [i.id, i]));
  ctx.body = [...list.values()].map((i): TicketParentOption => ({ id: i.id, key: i.key, title: i.fields.summary ?? '', statusName: i.fields.status?.name ?? '' }));
}

/** 選ばれた種類と親を Jira と照らし、チケットを作るときの項目にする。種類を省くと、設定の種類。だめなら投げる */
export async function placeFields(c: TicketConnection, issueTypeId: unknown, parentId: unknown): Promise<Record<string, unknown>> {
  const types = await createTypes(c, c.spaceKey);
  const type = pickType(types, issueTypeId ?? c.issueTypeId);
  const level = levelOf(type);
  const issuetype = { id: type.id };
  if (parentId === undefined || parentId === null) {
    if (level === 'subtask') throw new JiraError('サブタスクにするには、親のタスクを選んでください', 400, 0);
    return { issuetype };
  }
  if (typeof parentId !== 'string' || !/^\d+$/.test(parentId)) throw new JiraError('親のチケットを選び直してください', 400, 0);
  if (level === 'epic') throw new JiraError('エピックには、親を付けられません', 400, 0);
  const parent = await find(c, parentId);
  if (!parent || !fits(parent, c, parentTypeIds(types, level))) throw new JiraError('選んだ親のチケットは使えません。選び直してください', 409, 0);
  return { issuetype, parent: { id: parent.id } };
}
