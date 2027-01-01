import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, beforeEach, test } from 'node:test';
import type { RouterContext } from '@koa/router';

// 本物のデータにも Jira にも触れないよう、一時フォルダの DB と、偽物の fetch で確かめる
const dir = mkdtempSync(path.join(tmpdir(), 'claude-office-move-'));
process.env.DB_FILE = path.join(dir, 'test.db');
process.env.JIRA_API_TOKEN = 'test-token';
// 本物の Keychain を読まない（44 は「登録が無い」）
process.env.CLAUDE_OFFICE_SECURITY = path.join(dir, 'security');
writeFileSync(process.env.CLAUDE_OFFICE_SECURITY, '#!/bin/sh\nexit 44\n', { mode: 0o755 });
execFileSync(process.execPath, ['--import', 'tsx', 'server/migrate.ts'], { stdio: 'pipe' });
const repo = await import('@server/repository');
const { moveTaskToTicket } = await import('@server/api/tickets/moveTaskToTicket');
const { listIssueTypes, listParents } = await import('@server/api/tickets/ticketParents');
const { sqlite } = await import('@server/db/client');
const realFetch = globalThis.fetch;
after(() => {
  globalThis.fetch = realFetch;
  sqlite.close();
  rmSync(dir, { recursive: true, force: true });
});

const c = await repo.saveTicketConnection({ siteUrl: 'https://x', cloudId: 'c', spaceId: '1', spaceKey: 'TWU', accountEmail: 'a@example.com', accountId: 'me', issueTypeId: '11', startDateFieldId: null, statusMap: {} });
assert.ok(c);

const TYPES = [
  { id: '10', name: 'エピック', subtask: false, hierarchyLevel: 1 },
  { id: '11', name: 'タスク', subtask: false, hierarchyLevel: 0 },
  { id: '12', name: 'サブタスク', subtask: true, hierarchyLevel: -1 },
];
const jiraIssue = (id: string, type: number, project = '1') => ({
  id, key: `TWU-${id}`,
  fields: { summary: `件名${id}`, status: { name: '進行中', statusCategory: { key: 'indeterminate' } }, assignee: { accountId: 'other' }, project: { id: project }, issuetype: TYPES[type] },
});
/** Jira にあるチケット。どれもほかの人の担当 */
const ISSUES = [jiraIssue('100', 0), jiraIssue('200', 1), jiraIssue('300', 1, '9')];

let created: Record<string, unknown>[];
let searches: { jql: string; maxResults: number }[];
const reply = (status: number, body?: unknown) => new Response(body === undefined ? null : JSON.stringify(body), { status });
globalThis.fetch = (async (input: string, init?: RequestInit) => {
  const at = new URL(input).pathname.split('/rest/api/3')[1];
  if (at === '/myself') return reply(200, { accountId: 'me' });
  if (at === '/issue/createmeta/TWU/issuetypes') return reply(200, { issueTypes: TYPES });
  if (at === '/search/jql') {
    const body = JSON.parse(String(init?.body));
    if (!body.jql.includes('issuetype in')) return reply(200, { issues: [], isLast: true });
    searches.push(body);
    // 続きのページがあっても、読みに行かないことも確かめる
    return reply(200, { issues: ISSUES.filter((i) => i.fields.project.id === '1' && body.jql.includes(`"${i.fields.issuetype.id}"`)), nextPageToken: 'more', isLast: false });
  }
  if (at === '/issue' && init?.method === 'POST') {
    created.push(JSON.parse(String(init.body)).fields);
    return reply(201, { id: '500', key: 'TWU-500' });
  }
  const found = ISSUES.find((i) => at === `/issue/${i.id}` || at === `/issue/${i.key}`);
  return found ? reply(200, found) : reply(404, {});
}) as typeof fetch;

beforeEach(async () => {
  created = [];
  searches = [];
  for (const l of await repo.listTicketLinks()) await repo.closeTicketLink(l.id);
});

async function move(body: Record<string, unknown>) {
  const task = await repo.createTask({ title: '見積もり', kind: 'work', status: 'todo', startDate: null, endDate: null, refUrl: '', meeting: '', minutes: null, steps: '', sessionId: null });
  assert.ok(task !== 'no-parent');
  const ctx = { params: { id: task.id }, request: { body: { connectionId: c?.id, ...body } } } as unknown as RouterContext;
  const error = await moveTaskToTicket(ctx).then(() => null, (e: { status: number; message: string }) => e);
  return { ctx, error, left: (await repo.getTask(task.id)) !== null };
}
const parents = async (query: Record<string, string>) => {
  const ctx = { params: { id: c?.id }, query } as unknown as RouterContext;
  await listParents(ctx);
  return (ctx.body as { key: string }[]).map((p) => p.key);
};

test('スペースで作れる種類を階層付きで、設定の種類と一緒に返す', async () => {
  const ctx = { params: { id: c?.id }, query: {} } as unknown as RouterContext;
  await listIssueTypes(ctx);
  assert.deepEqual(ctx.body, { firstId: '11', types: [
    { id: '10', name: 'エピック', level: 'epic' },
    { id: '11', name: 'タスク', level: 'task' },
    { id: '12', name: 'サブタスク', level: 'subtask' },
  ] });
});

test('親の候補は、種類に合う階層のものを、ほかの人の担当でも出す。1ページで止める', async () => {
  assert.deepEqual(await parents({ issueTypeId: '11' }), ['TWU-100']);
  assert.deepEqual(await parents({ issueTypeId: '12' }), ['TWU-200']);
  assert.equal(searches.length, 2);
  assert.ok(searches.every((s) => !s.jql.includes('assignee')));
});

test('親の候補は、番号でも探せる。階層やスペースが違うものと、無い番号は出さない', async () => {
  assert.equal((await parents({ issueTypeId: '12', q: '200' }))[0], 'TWU-200');
  assert.deepEqual(await parents({ issueTypeId: '11', q: '999' }), ['TWU-100']);
  assert.ok(!(await parents({ issueTypeId: '12', q: '100' })).includes('TWU-100'));
  assert.ok(!(await parents({ issueTypeId: '12', q: '300' })).includes('TWU-300'));
});

test('エピックは、親なしでそのまま作る', async () => {
  const { error, left } = await move({ issueTypeId: '10' });
  assert.equal(error, null);
  assert.deepEqual(created[0].issuetype, { id: '10' });
  assert.ok(!('parent' in created[0]));
  assert.equal(left, false);
});

test('タスクは、親のエピックがあってもなくても作れる', async () => {
  assert.equal((await move({ issueTypeId: '11' })).error, null);
  assert.equal((await move({ issueTypeId: '11', parentId: '100' })).error, null);
  assert.ok(!('parent' in created[0]));
  assert.deepEqual(created[1].parent, { id: '100' });
});

test('種類を省くと、設定の種類で作る', async () => {
  assert.equal((await move({})).error, null);
  assert.deepEqual(created[0].issuetype, { id: '11' });
});

test('サブタスクは、親のタスクを付けて作る', async () => {
  assert.equal((await move({ issueTypeId: '12', parentId: '200' })).error, null);
  assert.deepEqual(created[0].parent, { id: '200' });
});

test('サブタスクに親が無ければ、何も作らず、タスクを残す', async () => {
  const { error, left } = await move({ issueTypeId: '12' });
  assert.equal(error?.status, 400);
  assert.match(error?.message ?? '', /親のタスク/);
  assert.deepEqual([created.length, left], [0, true]);
});

test('階層やスペースの違う親・無い親・知らない種類では、何も作らず、タスクを残す', async () => {
  for (const body of [
    { issueTypeId: '12', parentId: '100' },
    { issueTypeId: '11', parentId: '200' },
    { issueTypeId: '10', parentId: '100' },
    { issueTypeId: '12', parentId: '300' },
    { issueTypeId: '12', parentId: '999' },
    { issueTypeId: '12', parentId: '../myself' },
    { issueTypeId: '99' },
  ]) {
    const { error, left } = await move(body);
    assert.ok(error, JSON.stringify(body));
    assert.deepEqual([created.length, left], [0, true]);
  }
});
