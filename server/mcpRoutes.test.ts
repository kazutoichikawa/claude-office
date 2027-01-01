import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import type { RouterContext } from '@koa/router';
import type { LiveEvent } from '@server/lib/liveEvents';

// 本物のデータに触れないよう、一時フォルダの DB で確かめる（client.ts は読み込んだときに DB_FILE を開く）
const dir = mkdtempSync(path.join(tmpdir(), 'claude-office-db-'));
process.env.DB_FILE = path.join(dir, 'test.db');
execFileSync(process.execPath, ['--import', 'tsx', 'server/migrate.ts'], { stdio: 'pipe' });
const repo = await import('@server/repository');
const { sqlite } = await import('@server/db/client');
const { subscribe } = await import('@server/lib/liveEvents');
const { createSession } = await import('@server/api/sessions/createSession');
const { deleteSession } = await import('@server/api/sessions/deleteSession');
const { setTaskStatus } = await import('@server/api/tasks/taskRoutes');
const events: LiveEvent[] = [];
const unsubscribe = subscribe((e) => events.push(e));
after(() => {
  unsubscribe();
  sqlite.close();
  rmSync(dir, { recursive: true, force: true });
});

/** ハンドラを、本文とパスの ID だけを持つ ctx で呼ぶ */
async function call(handler: (ctx: RouterContext) => Promise<void>, o: { body?: unknown; id?: string }) {
  const ctx = { request: { body: o.body }, params: { id: o.id }, status: 404, body: undefined as unknown };
  await handler(ctx as unknown as RouterContext);
  return ctx;
}

test('セッションの追加と削除を、開いている画面に知らせる。追加は、始めるリンクも返す', async () => {
  await repo.createDepartment({ id: 'd1', name: '開発部', color: '#fff', col: 0, row: 0, scenarioId: 's' });
  const created = await call(createSession, { body: { departmentId: 'd1', title: 'テスト', kind: 'code' } });
  assert.equal(created.status, 201);
  const { linkToken, openUrl, ...session } = created.body as { id: string; linkToken: string; openUrl: string };
  const q = new URL(openUrl).searchParams.get('q') ?? '';
  assert.match(openUrl, /^claude:\/\/code\/new\?/);
  assert.match(q, /開発部の「テスト」/);
  assert.ok(q.includes(`[claude-office:${linkToken}]`));
  // 目印は、作った人にだけ返す
  assert.deepEqual(events.splice(0), [{ type: 'session-added', session }]);

  // 名前に ' があっても、リンクは open '…' の中で途切れない
  const quoted = await call(createSession, { body: { departmentId: 'd1', title: "It's", kind: 'chat' } });
  assert.match((quoted.body as { openUrl: string }).openUrl, /^claude:\/\/[^'\s]+$/);
  await repo.deleteSession((quoted.body as { id: string }).id);
  events.length = 0;

  assert.equal((await call(deleteSession, { id: session.id })).status, 204);
  assert.deepEqual(events.splice(0), [{ type: 'session-removed', sessionId: session.id }]);
  assert.equal((await call(deleteSession, { id: session.id })).status, 404);
  assert.deepEqual(events, []);
});

test('タスクのステータスだけを変え、開いている画面に知らせる', async () => {
  const task = await repo.createTask({ title: '調べる', kind: 'research', status: 'todo', startDate: null, endDate: null, refUrl: '', meeting: '', minutes: null, steps: '', sessionId: null });
  assert.ok(typeof task === 'object');
  // ほかの項目を送っても、変えない
  const res = await call(setTaskStatus, { id: task.id, body: { status: 'doing', title: '別の名前', steps: 'x' } });
  const changed = { ...task, status: 'doing', stepsState: 'ready' };
  assert.deepEqual(res.body, changed);
  assert.deepEqual(await repo.getTask(task.id), changed);
  assert.deepEqual(events.splice(0), [{ type: 'task-changed', task: changed }]);

  for (const body of [{}, { status: 'nai' }, { status: null }, null]) assert.equal((await call(setTaskStatus, { id: task.id, body })).status, 400);
  assert.equal((await call(setTaskStatus, { id: 'nai', body: { status: 'done' } })).status, 404);
  assert.equal((await repo.getTask(task.id))?.status, 'doing');
  assert.deepEqual(events, []);
});
