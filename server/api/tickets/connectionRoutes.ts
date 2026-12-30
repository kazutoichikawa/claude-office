import type { RouterContext } from '@koa/router';
import * as repo from '@server/repository';
import { readJsonBody, sendError } from '@server/lib/http';
import { jiraToken, probe } from '@server/lib/jiraClient';
import { inTurn, refresh, resetTickets } from '@server/lib/ticketSync';
import { validateConnectionInput, validateMapping } from '@/domain/ticket';

const current = async () => ({ connection: await repo.getTicketConnection(), tokenSet: (await jiraToken()) !== null });

/** GET /api/ticket-connection — { connection（未設定なら null）, tokenSet }。トークンそのものは返さない */
export async function getConnection(ctx: RouterContext): Promise<void> {
  ctx.body = await current();
}

/** POST /api/ticket-connection/test — 保存せずに確かめる { siteUrl, spaceKey, accountEmail } → 見つかったアカウント・スペース・チケットの種類・日付の項目・ステータス */
export async function testConnection(ctx: RouterContext): Promise<void> {
  const check = validateConnectionInput(readJsonBody(ctx));
  if (!check.ok) return sendError(ctx, 400, check.error);
  ctx.body = await probe(check.value);
}

/** PUT /api/ticket-connection — もう一度確かめてから保存し、取得する { siteUrl, spaceKey, accountEmail, issueTypeId, startDateFieldId, statusMap } */
export async function saveConnection(ctx: RouterContext): Promise<void> {
  const body = readJsonBody(ctx);
  const check = validateConnectionInput(body);
  if (!check.ok) return sendError(ctx, 400, check.error);
  const { accountName: _accountName, spaceName: _spaceName, issueTypes, dateFields, statuses, ...found } = await probe(check.value);
  const mapping = validateMapping(body, { issueTypes, dateFields, statuses });
  if (!mapping.ok) return sendError(ctx, 400, mapping.error);
  await inTurn(async () => {
    const before = await repo.getTicketConnection();
    // 別の場所のチケットは、ID が同じでも別もの
    if (before && (before.cloudId !== found.cloudId || before.spaceId !== found.spaceId || before.accountId !== found.accountId)) await resetTickets();
    await repo.saveTicketConnection({ ...found, ...mapping.value });
    await refresh();
  });
  ctx.body = await current();
}
