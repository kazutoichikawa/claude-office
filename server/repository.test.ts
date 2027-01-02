import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

// 本物のデータに触れないよう、一時フォルダの DB で確かめる（client.ts は読み込んだときに DB_FILE を開く）
const dir = mkdtempSync(path.join(tmpdir(), 'claude-office-db-'));
process.env.DB_FILE = path.join(dir, 'test.db');
execFileSync(process.execPath, ['--import', 'tsx', 'server/migrate.ts'], { stdio: 'pipe' });
const repo = await import('@server/repository');
const { sqlite } = await import('@server/db/client');
after(() => {
  sqlite.close();
  rmSync(dir, { recursive: true, force: true });
});

const dept = (id: string, col: number, row = 0) => repo.createDepartment({ id, name: id, color: '#fff', col, row, scenarioId: 's' });
const claude = (id: string, departmentId: string | null, url?: string) => repo.createSession({ id, title: id, color: '#fff', departmentId, url });
const task = (title: string, sessionId: string | null = null) =>
  repo.createTask({ title, kind: 'build', status: 'todo', startDate: null, endDate: null, refUrl: '', meeting: '', minutes: null, steps: '', sessionId });
const connection = (spaceKey: string) =>
  repo.saveTicketConnection({ siteUrl: 'https://x', cloudId: 'c', spaceId: spaceKey, spaceKey, accountEmail: 'a@example.com', accountId: 'a', issueTypeId: '1', startDateFieldId: null, statusMap: {} });

test('DB のファイルは自分だけが読める', () => {
  assert.equal(statSync(process.env.DB_FILE as string).mode & 0o777, 0o600);
});

test('部署を消すと、セッションとプロダクトも消え、セッションは削除済みとして覚える', async () => {
  await dept('d1', 0);
  await claude('s1', 'd1', 'https://claude.ai/chat/11111111-1111-4111-8111-111111111111');
  const product = await repo.createProduct('d1', { name: 'p', description: '', targetRevenue: 0, url: null });
  assert.ok(typeof product === 'object');
  assert.equal(await repo.createProduct('d1', { name: 'p', description: '', targetRevenue: 0, url: null }), 'duplicate');
  assert.ok(await repo.addLedgerRow('costs', product.id, { item: '費用', amount: 100 }));
  assert.equal(await repo.addLedgerRow('costs', 'nai', { item: '費用', amount: 100 }), null);
  assert.equal((await repo.listProducts())[0].costs[0].amount, 100);

  assert.equal(await repo.deleteDepartment('d1'), true);
  assert.equal(await repo.getSession('s1'), null);
  assert.deepEqual(await repo.listProducts(), []);
  assert.equal((await repo.listDismissed()).length, 1);
});

test('本棚の資料：1つの部署にいくつでも置け、部署を消すと一緒に消える', async () => {
  await dept('shelf', 5);
  const a = await repo.createShelfItem('shelf', { title: 'A', url: 'https://a.jp' });
  assert.ok(a);
  assert.ok(await repo.createShelfItem('shelf', { title: 'B', url: 'https://b.jp' }));
  assert.equal(await repo.createShelfItem('nai', { title: 'C', url: 'https://c.jp' }), null);
  assert.equal((await repo.updateShelfItem(a.id, { title: 'A2', url: 'https://a2.jp' }))?.departmentId, 'shelf');
  assert.deepEqual((await repo.listShelfItems()).map((i) => i.title).sort(), ['A2', 'B']);
  assert.equal(await repo.deleteShelfItem(a.id), true);
  assert.equal(await repo.deleteShelfItem(a.id), false);
  await repo.deleteDepartment('shelf');
  assert.deepEqual(await repo.listShelfItems(), []);
});

test('部署の並び替え：場所の重複にならずに置き直す', async () => {
  for (const [i, id] of ['a', 'b', 'c'].entries()) await dept(id, i);
  assert.deepEqual((await repo.reorderDepartments(['c', 'a', 'b'])).map((d) => d.id), ['c', 'a', 'b']);
});

test('タスク：担当がいなければ断り、担当が消えたら担当なしになる', async () => {
  assert.equal(await task('t', 'nai'), 'no-parent');
  await claude('s2', null);
  const t = await task('t', 's2');
  assert.ok(typeof t === 'object');
  assert.equal(await repo.hasWork('s2'), true);
  const asked = await repo.markStepsAsked(t.id);
  assert.equal(asked?.stepsState, 'asked');
  await repo.removeSession('s2');
  assert.equal((await repo.getTask(t.id))?.sessionId, null);
});

test('参照資料：上限を超えず、足されたあとはチケットに置き換えない', async () => {
  const { TASK_FILES_MAX } = await import('@/domain/taskFiles');
  const t = await task('資料');
  const c = await connection('AAA');
  assert.ok(typeof t === 'object' && c);
  const add = (id: string) => repo.addTaskFile({ id, taskId: t.id, name: 'a.pdf', size: 1 });
  const results = await Promise.all(Array.from({ length: TASK_FILES_MAX + 2 }, (_, i) => add(`f${i}`)));
  assert.equal(results.filter((r) => r === 'full').length, 2);
  assert.equal(await repo.addTaskFile({ id: 'x', taskId: 'nai', name: 'a.pdf', size: 1 }), 'no-parent');

  const issue = { id: '1', key: 'AAA-1' };
  assert.equal(await repo.replaceTaskWithLink(t.id, c.id, issue, ['f0']), 'files-changed');
  assert.ok(await repo.getTask(t.id));
  const link = await repo.replaceTaskWithLink(t.id, c.id, issue, Array.from({ length: TASK_FILES_MAX }, (_, i) => `f${i}`));
  assert.ok(typeof link === 'object' && link.issueKey === 'AAA-1');
  assert.equal(await repo.getTask(t.id), null);
});

test('チケット：キーを合わせ、閉じたら未配属の担当も外す', async () => {
  const c = await connection('BBB');
  assert.ok(c);
  await repo.addTicketLinks(c.id, [{ id: '9', key: 'BBB-1' }], []);
  await repo.addTicketLinks(c.id, [{ id: '9', key: 'BBB-2' }], []);
  const links = (await repo.listTicketLinks()).filter((l) => l.connectionId === c.id);
  assert.deepEqual(links.map((l) => l.issueKey), ['BBB-2']);
  await claude('s3', null);
  await repo.updateTicketLink(links[0].id, { sessionId: 's3' });
  assert.equal(await repo.closeTicketLink(links[0].id), 's3');
  assert.equal(await repo.getSession('s3'), null);
});

test('途中で失敗したら、全部取り消す', async () => {
  const t = await task('残る');
  assert.ok(typeof t === 'object');
  await assert.rejects(repo.replaceTaskWithLink(t.id, 'nai', { id: '2', key: 'X-1' }, []));
  assert.ok(await repo.getTask(t.id));
});

test('セッションの並び替え：ids の順に番号を付け、部署を移すと外れる', async () => {
  await dept('order', 20);
  for (const id of ['o1', 'o2', 'o3']) await claude(id, 'order');
  assert.deepEqual((await repo.reorderSessions(['o3', 'o1'])).map((s) => [s.id, s.sortOrder]), [['o3', 0], ['o1', 1]]);
  assert.equal((await repo.getSession('o2'))?.sortOrder, undefined);
  assert.equal((await repo.assignDepartment('o3', null))?.sortOrder, undefined);
});
