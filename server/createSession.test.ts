import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import type { RouterContext } from '@koa/router';

// 本物のデータに触れないよう、一時フォルダの DB で確かめる
const dir = mkdtempSync(path.join(tmpdir(), 'claude-office-create-'));
process.env.DB_FILE = path.join(dir, 'test.db');
execFileSync(process.execPath, ['--import', 'tsx', 'server/migrate.ts'], { stdio: 'pipe' });
const repo = await import('@server/repository');
const { createSession } = await import('@server/api/sessions/createSession');
const { receiveClaudeCodeHook } = await import('@server/webhooks/receiveClaudeCodeHook');
const { sqlite } = await import('@server/db/client');
after(() => {
  sqlite.close();
  rmSync(dir, { recursive: true, force: true });
});

type Reply = { status: number; body: { id: string; departmentId: string | null; linkToken: string; openUrl: string } };
const create = async (body: Record<string, unknown>) => {
  const ctx = { request: { body }, query: {}, params: {}, set: () => {} } as unknown as RouterContext;
  await createSession(ctx);
  return ctx as unknown as Reply;
};

test('departmentId が null なら、部署に属さないセッションを作る。目印で見つけられる', async () => {
  const { status, body } = await create({ departmentId: null, title: 'Claude', kind: 'code' });
  assert.equal(status, 201);
  assert.equal(body.departmentId, null);
  assert.equal(new URL(body.openUrl).searchParams.get('q'), `「Claude」として作業を始めます。\n\n[claude-office:${body.linkToken}]`);
  assert.equal((await repo.findSessionByLinkToken(body.linkToken))?.id, body.id);
});

test('departmentId が無いか、知らない部署なら作らない', async () => {
  const before = (await repo.listSessions()).length;
  assert.equal((await create({ title: 'Claude', kind: 'code' })).status, 400);
  assert.equal((await create({ departmentId: 'nai', title: 'Claude', kind: 'code' })).status, 404);
  assert.equal((await repo.listSessions()).length, before);
});

test('スケジュールは、種類なしで保存し、Cowork を開くリンクを返す', async () => {
  const { status, body } = await create({ departmentId: null, title: '毎朝', kind: 'scheduler' });
  assert.equal(status, 201);
  assert.match(body.openUrl, /^claude:\/\/cowork\/new\?/);
  const saved = await repo.findSessionByLinkToken(body.linkToken);
  assert.ok(saved && !saved.kind);
  await repo.removeUnassignedSession(saved.id); // 紐づけの待ちを終わらせる
});

test('Code は、送信された「〇〇として作業を始めます」の〇〇が、セッションの名前になる', async () => {
  const { body } = await create({ departmentId: null, title: 'Claude', kind: 'code' });
  const sent = (new URL(body.openUrl).searchParams.get('q') ?? '').replace('Claude', 'ログイン修正');
  const hook = { hook_event_name: 'UserPromptSubmit', session_id: '11111111-2222-4333-8444-555555555555', prompt: sent };
  await receiveClaudeCodeHook({ request: { body: hook }, query: {}, params: {}, set: () => {} } as unknown as RouterContext);
  const saved = await repo.getSession(body.id);
  assert.equal(saved?.title, 'ログイン修正');
  assert.ok(saved?.claudeCodeConnected);
});
