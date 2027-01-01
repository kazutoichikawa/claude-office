import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, beforeEach, test } from 'node:test';
import type { RouterContext } from '@koa/router';

// 本物のデータにも Jira にも触れないよう、一時フォルダの DB と、偽物の fetch で確かめる
const dir = mkdtempSync(path.join(tmpdir(), 'claude-office-delete-'));
process.env.DB_FILE = path.join(dir, 'test.db');
process.env.JIRA_API_TOKEN = 'test-token';
// 本物の Keychain を読まない（44 は「登録が無い」）
process.env.CLAUDE_OFFICE_SECURITY = path.join(dir, 'security');
writeFileSync(process.env.CLAUDE_OFFICE_SECURITY, '#!/bin/sh\nexit 44\n', { mode: 0o755 });
execFileSync(process.execPath, ['--import', 'tsx', 'server/migrate.ts'], { stdio: 'pipe' });
const repo = await import('@server/repository');
const routes = await import('@server/api/tickets/ticketRoutes');
const { sqlite } = await import('@server/db/client');
const realFetch = globalThis.fetch;
after(() => {
  globalThis.fetch = realFetch;
  sqlite.close();
  rmSync(dir, { recursive: true, force: true });
});

const c = await repo.saveTicketConnection({ siteUrl: 'https://x', cloudId: 'c', spaceId: '1', spaceKey: 'TWU', accountEmail: 'a@example.com', accountId: 'me', issueTypeId: '1', startDateFieldId: null, statusMap: {} });
assert.ok(c);

/** Jira にあるチケット：ID → サブタスクの ID */
let jira: Map<string, string[]>;
let deletes: string[];
/** 削除の直前に、Jira の側で起きること */
let beforeDelete: () => void;

const reply = (status: number, body?: unknown) => new Response(body === undefined ? null : JSON.stringify(body), { status });
const subtask = (id: string) => ({ id, key: `TWU-${id}`, fields: { summary: `子${id}`, status: { name: '完了' } } });
globalThis.fetch = (async (input: string, init?: RequestInit) => {
  const url = new URL(input);
  const at = url.pathname.split('/rest/api/3')[1];
  if (at === '/search/jql') return reply(200, { issues: [], isLast: true });
  if (at === '/myself') return reply(200, { accountId: 'me' });
  const id = at.replace('/issue/', '');
  if (init?.method === 'DELETE') {
    beforeDelete();
    deletes.push(`${id}${url.search}`);
  }
  const children = jira.get(id);
  if (!children) return reply(404, {});
  if (init?.method !== 'DELETE') return reply(200, { id, key: `TWU-${id}`, fields: { subtasks: children.map(subtask) } });
  if (children.length && url.searchParams.get('deleteSubtasks') !== 'true') return reply(400, { errorMessages: [`課題 'TWU-${id}' はサブタスクです。`] });
  for (const gone of [id, ...children]) jira.delete(gone);
  return reply(204);
}) as typeof fetch;

beforeEach(async () => {
  jira = new Map([['6', ['7', '8']], ['7', []], ['8', []], ['9', []]]);
  deletes = [];
  beforeDelete = () => {};
  for (const l of await repo.listTicketLinks()) await repo.closeTicketLink(l.id);
  await repo.addTicketLinks(c.id, ['6', '7', '9'].map((id) => ({ id, key: `TWU-${id}` })), []);
});

const linked = async () => (await repo.listTicketLinks()).map((l) => l.issueId).sort();
async function ctxOf(issueId: string, query: Record<string, string> = {}): Promise<RouterContext> {
  const link = (await repo.listTicketLinks()).find((l) => l.issueId === issueId);
  return { params: { id: link?.id }, query } as unknown as RouterContext;
}
const remove = async (issueId: string, subtasks?: string) => {
  const ctx = await ctxOf(issueId, subtasks === undefined ? {} : { subtasks });
  await routes.deleteTicket(ctx);
  return ctx.status;
};

test('サブタスクの一覧は、キー・件名・ステータスを返す', async () => {
  const ctx = await ctxOf('6');
  await routes.listSubtasks(ctx);
  assert.deepEqual(ctx.body, [
    { id: '7', key: 'TWU-7', title: '子7', statusName: '完了' },
    { id: '8', key: 'TWU-8', title: '子8', statusName: '完了' },
  ]);
});

test('サブタスクの無いチケットは、deleteSubtasks を付けずに消す', async () => {
  assert.equal(await remove('9'), 204);
  assert.deepEqual(deletes, ['9']);
  assert.ok(!(await linked()).includes('9'));
});

test('確認したサブタスクと同じなら、親ごと消して、サブタスクの紐付けも消す', async () => {
  assert.equal(await remove('6', '8,7'), 204);
  assert.deepEqual(deletes, ['6?deleteSubtasks=true']);
  assert.deepEqual([...jira.keys()], ['9']);
  const left = await linked();
  assert.ok(!left.includes('6') && !left.includes('7'));
});

test('確認していないサブタスクがあるか、減っていれば、何も消さない', async () => {
  for (const confirmed of [undefined, '7', '7,8,99']) await assert.rejects(remove('6', confirmed), { status: 409, message: /サブタスク/ });
  assert.deepEqual(deletes, []);
  assert.deepEqual(await linked(), ['6', '7', '9']);
});

test('確かめた直後にサブタスクが増えたら、Jira の文面ではなく、確かめ直すよう伝える', async () => {
  beforeDelete = () => void jira.set('9', ['10']);
  await assert.rejects(remove('9'), { status: 409, message: /確認していないサブタスク/ });
  assert.ok((await linked()).includes('9'));
});

test('Jira で先に消えていたチケットは、紐付けだけを消す', async () => {
  jira.delete('9');
  assert.equal(await remove('9'), 204);
  assert.ok(!(await linked()).includes('9'));
});
