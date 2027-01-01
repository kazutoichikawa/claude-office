import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, beforeEach, test } from 'node:test';
import type { RouterContext } from '@koa/router';

// 本物の Keychain・データ・.env に触れないよう、偽物の security と一時フォルダで確かめる
const dir = mkdtempSync(path.join(tmpdir(), 'claude-office-token-'));
const at = (name: string) => path.join(dir, name);
const [item, calls, mode] = [at('item'), at('calls'), at('mode')];
writeFileSync(
  at('security'),
  `#!${process.execPath}
const fs = require('node:fs');
const args = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(calls)}, args.join(' ') + '\\n');
const mode = fs.readFileSync(${JSON.stringify(mode)}, 'utf8');
const item = ${JSON.stringify(item)};
if (mode === 'locked') process.exit(args[0] === '-i' ? 0 : 36);
if (args[0] === '-i') {
  const hex = /-X ([0-9a-f]+)/.exec(fs.readFileSync(0, 'utf8'))[1];
  if (mode !== 'write-fails') fs.writeFileSync(item, Buffer.from(hex, 'hex'));
  process.exit(0); // 本物も、中のコマンドが失敗しても 0 で終わる
}
if (!fs.existsSync(item)) process.exit(44);
if (args[0] === 'find-generic-password') console.log(fs.readFileSync(item, 'utf8'));
else fs.rmSync(item);
`,
  { mode: 0o755 },
);
process.env.CLAUDE_OFFICE_SECURITY = at('security');
process.env.DB_FILE = at('test.db');
execFileSync(process.execPath, ['--import', 'tsx', 'server/migrate.ts'], { stdio: 'pipe' });
const routes = await import('@server/api/tickets/connectionRoutes');
const { jiraToken } = await import('@server/lib/jiraClient');
const { sqlite } = await import('@server/db/client');
const home = process.cwd();
process.chdir(dir); // .env は、いまのフォルダから読む
after(() => {
  process.chdir(home);
  sqlite.close();
  rmSync(dir, { recursive: true, force: true });
});

beforeEach(() => {
  for (const f of [item, calls, at('.env')]) rmSync(f, { force: true });
  writeFileSync(mode, 'ok');
  delete process.env.JIRA_API_TOKEN;
});

const ctxOf = (body?: unknown) => ({ params: {}, request: { body } }) as unknown as RouterContext;
async function put(token: unknown) {
  const ctx = ctxOf({ token });
  await routes.saveToken(ctx);
  return ctx;
}
async function state() {
  const ctx = ctxOf();
  await routes.listConnections(ctx);
  return ctx.body as { tokenSource: string | null; tokenError: string | null };
}

test('登録すると Keychain に入り、トークンは引数にも返事にも出ない', async () => {
  const ctx = await put('  secret=A_b"1\n');
  assert.deepEqual(ctx.body, { tokenSource: 'keychain', tokenError: null }); // 画面は JSON として読む
  assert.equal(await jiraToken(), 'secret=A_b"1');
  const s = await state();
  assert.equal(s.tokenSource, 'keychain');
  assert.ok(!JSON.stringify(s).includes('secret'));
  const args = readFileSync(calls, 'utf8');
  assert.ok(!args.includes('secret') && !args.includes(Buffer.from('secret').toString('hex')));
});

test('もう一度登録すると、置き換わる', async () => {
  await put('first');
  await put('second');
  assert.equal(await jiraToken(), 'second');
});

test('空・途中の空白・全角・長すぎるもの・文字列でないものは断る', async () => {
  for (const bad of ['', '  ', 'a b', 'a\nb', 'トークン', 'a'.repeat(1001), 1, undefined]) assert.equal((await put(bad)).status, 400);
  assert.ok(!existsSync(item));
});

test('Keychain に無ければ .env を使い、あれば Keychain を優先する', async () => {
  assert.deepEqual([await jiraToken(), (await state()).tokenSource], [null, null]);
  writeFileSync(at('.env'), 'JIRA_API_TOKEN=from-env\n');
  assert.deepEqual([await jiraToken(), (await state()).tokenSource], ['from-env', 'env']);
  await put('from-keychain');
  assert.deepEqual([await jiraToken(), (await state()).tokenSource], ['from-keychain', 'keychain']);
});

test('削除すると Keychain から消える。もう無くても成功する', async () => {
  await put('secret');
  for (let i = 0; i < 2; i++) {
    const ctx = ctxOf();
    await routes.deleteToken(ctx);
    assert.equal(ctx.status, 204);
  }
  assert.equal((await state()).tokenSource, null);
});

test('Keychain を読めないときは、未登録とも .env とも扱わず、わけを返す', async () => {
  writeFileSync(at('.env'), 'JIRA_API_TOKEN=from-env\n');
  writeFileSync(mode, 'locked');
  await assert.rejects(jiraToken(), { expose: true, message: /Keychain/ });
  const s = await state();
  assert.equal(s.tokenSource, null);
  assert.match(s.tokenError ?? '', /Keychain/);
});

test('security が 0 で終わっても、保存できていなければ失敗にする。文にトークンは出さない', async () => {
  for (const m of ['write-fails', 'locked']) {
    writeFileSync(mode, m);
    await assert.rejects(put('secret'), (e: Error) => /Keychain/.test(e.message) && !e.message.includes('secret'));
  }
});
