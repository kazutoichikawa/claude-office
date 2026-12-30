import type { RouterContext } from '@koa/router';
import * as repo from '@server/repository';
import { readJsonBody, sendError } from '@server/lib/http';
import { jiraToken, probe } from '@server/lib/jiraClient';
import { inTurn, refresh, removeSpace, resetTickets } from '@server/lib/ticketSync';
import { validateConnectionInput, validateMapping } from '@/domain/ticket';

const current = async () => ({ connections: await repo.listTicketConnections(), tokenSet: (await jiraToken()) !== null });

/** GET /api/ticket-connections — { connections（1スペースに1つ）, tokenSet }。トークンそのものは返さない */
export async function listConnections(ctx: RouterContext): Promise<void> {
  ctx.body = await current();
}

/** POST /api/ticket-connections/test — 保存せずに確かめる { siteUrl, spaceKey, accountEmail } → 見つかったアカウント・スペース・チケットの種類・日付の項目・ステータス */
export async function testConnection(ctx: RouterContext): Promise<void> {
  const check = validateConnectionInput(readJsonBody(ctx));
  if (!check.ok) return sendError(ctx, 400, check.error);
  ctx.body = await probe(check.value);
}

/** POST /api/ticket-connections（足す）・PUT /api/ticket-connections/:id（変える） — もう一度確かめてから保存し、取得する { siteUrl, spaceKey, accountEmail, issueTypeId, startDateFieldId, statusMap } */
export async function saveConnection(ctx: RouterContext): Promise<void> {
  const id: string | undefined = ctx.params.id;
  const body = readJsonBody(ctx);
  const check = validateConnectionInput(body);
  if (!check.ok) return sendError(ctx, 400, check.error);
  const { accountName: _accountName, spaceName: _spaceName, issueTypes, dateFields, statuses, ...found } = await probe(check.value);
  const mapping = validateMapping(body, { issueTypes, dateFields, statuses });
  if (!mapping.ok) return sendError(ctx, 400, mapping.error);
  await inTurn(async () => {
    const all = await repo.listTicketConnections();
    const before = all.find((c) => c.id === id);
    if (id && !before) return sendError(ctx, 404, 'Jira のスペースの設定が見つかりません');
    if (all.some((c) => c.id !== id && c.spaceKey === found.spaceKey)) return sendError(ctx, 409, `キーが ${found.spaceKey} のスペースは、もう追加してあります`);
    // 別の場所のチケットは、ID が同じでも別もの
    if (before && (before.cloudId !== found.cloudId || before.spaceId !== found.spaceId || before.accountId !== found.accountId)) await resetTickets(before.id);
    const saved = await repo.saveTicketConnection({ ...found, ...mapping.value }, id);
    if (saved) await refresh(saved, undefined, true);
    ctx.body = await current();
  });
}

/** DELETE /api/ticket-connections/:id — スペースの連携を外す（紐付けを消す。Jira のチケットは変わらない） */
export async function deleteConnection(ctx: RouterContext): Promise<void> {
  await inTurn(() => removeSpace(ctx.params.id));
  ctx.status = 204;
}
