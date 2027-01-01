import type { RouterContext } from '@koa/router';
import * as repo from '@server/repository';
import { readJsonBody, sendError } from '@server/lib/http';
import { findToken, JiraError, probe } from '@server/lib/jiraClient';
import * as keychain from '@server/lib/keychain';
import { inTurn, refresh, removeSpace, resetTickets, syncTickets } from '@server/lib/ticketSync';
import { errorForLog } from '@/domain/secrets';
import { validateConnectionInput, validateMapping, validateToken } from '@/domain/ticket';

/** トークンのある場所。Keychain を読めなくても、設定の画面は開けるように、わけを返す */
async function tokenState() {
  try {
    return { tokenSource: (await findToken()).source, tokenError: null };
  } catch (e) {
    if (!(e instanceof JiraError)) throw e;
    return { tokenSource: null, tokenError: e.message };
  }
}

const current = async () => ({ connections: await repo.listTicketConnections(), ...(await tokenState()) });

/** GET /api/ticket-connections — { connections（1スペースに1つ）, tokenSource（keychain / env / null）, tokenError }。トークンそのものは返さない */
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
    if (saved) await refresh(saved);
    ctx.body = await current();
  });
}

/** DELETE /api/ticket-connections/:id — スペースの連携を外す（紐付けを消す。Jira のチケットは変わらない） */
export async function deleteConnection(ctx: RouterContext): Promise<void> {
  await inTurn(() => removeSpace(ctx.params.id));
  ctx.status = 204;
}

/** トークンが変わったので、待たせずに取得し直す（失敗したわけは「タスク」に出る） */
const syncSoon = () => void syncTickets().catch((e) => console.error('[tickets] 取得に失敗しました', errorForLog(e)));

/** PUT /api/ticket-token — API トークンを Keychain に登録する（あれば置き換える） { token } → { tokenSource, tokenError } */
export async function saveToken(ctx: RouterContext): Promise<void> {
  const check = validateToken(readJsonBody(ctx)?.token);
  if (!check.ok) return sendError(ctx, 400, check.error);
  await keychain.saveToken(check.value);
  syncSoon();
  ctx.body = await tokenState();
}

/** DELETE /api/ticket-token — API トークンを Keychain から消す（.env のものは消さない） */
export async function deleteToken(ctx: RouterContext): Promise<void> {
  await keychain.removeToken();
  syncSoon();
  ctx.status = 204;
}
