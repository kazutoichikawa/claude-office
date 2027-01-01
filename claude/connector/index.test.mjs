import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { closeSync, existsSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const RUN = fileURLToPath(new URL('run.sh', import.meta.url));
const closers = [];
after(() => {
  for (const close of closers) close();
});

/** 偽の API。受け取った本文（無ければ undefined）を requests にためる */
async function fakeApi(handler) {
  const requests = [];
  const server = createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    requests.push({ method: req.method, url: req.url, body: raw ? JSON.parse(raw) : undefined });
    handler(res, requests.at(-1).body, requests.at(-1));
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  closers.push(() => {
    server.closeAllConnections();
    server.close();
  });
  return { port: server.address().port, requests, server };
}
const json = (res, status, body) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));

/** MCP サーバーを、使うときと同じ run.sh（サンドボックスの中）で起動する。戻り値の関数に、送るメッセージを渡すと返事が返る */
function connect(port, env = {}) {
  const child = spawn('/bin/bash', [RUN], { env: { ...process.env, CLAUDE_OFFICE_PORT: String(port), ...env }, stdio: ['pipe', 'pipe', 'inherit'] });
  closers.push(() => child.kill());
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  let id = 0;
  const request = async (method, params) => {
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params })}\n`);
    const reply = JSON.parse((await lines.next()).value);
    assert.equal(reply.id, id);
    return reply;
  };
  const call = async (name, args) => {
    const { result } = await request('tools/call', { name, arguments: args });
    return { isError: result.isError, text: result.content[0].text };
  };
  return { request, call, create: (args) => call('create_task', args), write: (line) => child.stdin.write(`${line}\n`) };
}

test('つなぐと、6つのツールを知らせる。通知と壊れた行には返事をしない', async () => {
  const mcp = connect(9);
  const init = await mcp.request('initialize', { protocolVersion: '2025-03-26', capabilities: {} });
  assert.equal(init.result.protocolVersion, '2025-03-26');
  assert.equal((await mcp.request('initialize', { protocolVersion: '1999-01-01' })).result.protocolVersion, '2025-06-18');
  mcp.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }));
  mcp.write('{');
  mcp.write('null');
  const { tools } = (await mcp.request('tools/list')).result;
  assert.deepEqual(tools.map((t) => t.name), ['create_task', 'list_tasks', 'update_task_status', 'list_sessions', 'create_session', 'delete_session']);
  assert.deepEqual(tools.map((t) => t.inputSchema.required ?? []), [['title', 'kind'], [], ['taskId', 'title', 'status'], [], ['departmentId', 'title', 'kind'], ['sessionId', 'title']]);
  assert.deepEqual(tools.map((t) => [t.annotations.readOnlyHint, t.annotations.destructiveHint]), [[false, false], [true, false], [false, false], [true, false], [false, false], [false, true]]);
  assert.equal((await mcp.request('nope')).error.code, -32601);
  assert.equal((await mcp.request('tools/call', { name: 'delete_task' })).error.code, -32602);
});

test('送った項目だけで、タスクを作る', async () => {
  const api = await fakeApi((res, body) => json(res, 201, { id: 't1', status: 'todo', startDate: null, endDate: null, ...body }));
  const mcp = connect(api.port);
  const plain = await mcp.create({ title: '競合を調べる', kind: 'research' });
  assert.equal(plain.isError, false);
  assert.match(plain.text, /「競合を調べる」.*調査.*日程なし/);
  const full = { title: '直す', kind: 'build', steps: '1. 見る', startDate: '2027-01-04', endDate: '2027-01-05', refUrl: 'https://example.com', meeting: '定例', minutes: 30 };
  assert.match((await mcp.create(full)).text, /2027-01-04〜2027-01-05/);
  assert.deepEqual(api.requests, [
    { method: 'POST', url: '/api/tasks', body: { title: '競合を調べる', kind: 'research' } },
    { method: 'POST', url: '/api/tasks', body: full },
  ]);
});

test('入力の誤りは、サーバーの理由をそのまま返す', async () => {
  const api = await fakeApi((res) => json(res, 400, { error: '開始日と終了日を両方入れてください' }));
  const got = await connect(api.port).create({ title: 'a', kind: 'work', startDate: '2027-01-04' });
  assert.equal(got.isError, true);
  assert.match(got.text, /開始日と終了日を両方入れてください/);
});

test('受け付けない項目があれば、作らずに知らせる', async () => {
  const api = await fakeApi((res) => json(res, 201, {}));
  const got = await connect(api.port).create({ title: 'a', kind: 'work', status: 'done' });
  assert.equal(got.isError, true);
  assert.match(got.text, /status/);
  assert.equal(api.requests.length, 0);
});

test('アプリが止まっていれば、起動を促す', async () => {
  const api = await fakeApi(() => {});
  api.server.close();
  await once(api.server, 'close');
  const got = await connect(api.port).create({ title: 'a', kind: 'work' });
  assert.equal(got.isError, true);
  assert.match(got.text, /起動/);
});

test('返事が来なければ、作られたかもしれないと伝える', async () => {
  const api = await fakeApi(() => {});
  const got = await connect(api.port, { CLAUDE_OFFICE_TIMEOUT_MS: '100' }).create({ title: 'a', kind: 'work' });
  assert.equal(got.isError, true);
  assert.match(got.text, /作られている可能性/);
});

test('別のアプリが答えたら、作ったと言わない', async () => {
  const api = await fakeApi((res) => res.writeHead(200, { 'content-type': 'text/html' }).end('<html></html>'));
  const got = await connect(api.port).create({ title: 'a', kind: 'work' });
  assert.equal(got.isError, true);
});

const TASKS = [
  { id: 't1', title: '競合を調べる', kind: 'research', status: 'todo', startDate: '2027-01-04', endDate: '2027-01-05', steps: '秘密の手順', refUrl: 'https://example.com', sessionId: 's1' },
  { id: 't2', title: '直す', kind: 'build', status: 'done', startDate: null, endDate: null, steps: '', refUrl: '', sessionId: null },
];
/** タスクのある、偽の API */
const taskApi = (onPut = (res, body) => json(res, 200, { ...TASKS[0], ...body })) =>
  fakeApi((res, body, { method }) => (method === 'PUT' ? onPut(res, body) : json(res, 200, TASKS)));

test('list_tasks：終わっていないタスクを返す。includeDone なら完了も返す。手順と URL は返さない', async () => {
  const mcp = connect((await taskApi()).port);
  const t1 = { id: 't1', title: '競合を調べる', kind: 'research', status: 'todo', startDate: '2027-01-04', endDate: '2027-01-05' };
  const t2 = { id: 't2', title: '直す', kind: 'build', status: 'done', startDate: null, endDate: null };
  const got = await mcp.call('list_tasks');
  assert.equal(got.isError, false);
  assert.deepEqual(JSON.parse(got.text), { tasks: [t1] });
  assert.deepEqual(JSON.parse((await mcp.call('list_tasks', { includeDone: true })).text), { tasks: [t1, t2] });
});

test('update_task_status：ID と名前が合うタスクのステータスだけを変える', async () => {
  const api = await taskApi();
  const mcp = connect(api.port);
  for (const args of [
    { taskId: 't1', title: '直す', status: 'doing' }, { taskId: 'nai', title: '直す', status: 'doing' },
    { taskId: 't1', title: '競合を調べる', status: 'nai' }, { taskId: 't1', title: '競合を調べる' }, { taskId: 't1', title: '競合を調べる', status: 'doing', steps: 'x' },
  ]) assert.equal((await mcp.call('update_task_status', args)).isError, true, JSON.stringify(args));
  const puts = () => api.requests.filter((r) => r.method === 'PUT');
  assert.deepEqual(puts(), []);
  const got = await mcp.call('update_task_status', { taskId: 't1', title: '競合を調べる', status: 'doing' });
  assert.equal(got.isError, false);
  assert.match(got.text, /「競合を調べる」.*TODO.*進行中/);
  assert.deepEqual(puts(), [{ method: 'PUT', url: '/api/tasks/t1/status', body: { status: 'doing' } }]);
  // もうそのステータスなら、送らない
  const same = await mcp.call('update_task_status', { taskId: 't2', title: '直す', status: 'done' });
  assert.equal(same.isError, false);
  assert.match(same.text, /すでに完了/);
  assert.equal(puts().length, 1);
});

test('update_task_status：変えられなければ、変えたと言わない', async () => {
  const args = { taskId: 't1', title: '競合を調べる', status: 'done' };
  const refused = await taskApi((res) => json(res, 404, { error: 'タスクが見つかりません' }));
  const bad = await connect(refused.port).call('update_task_status', args);
  assert.equal(bad.isError, true);
  assert.match(bad.text, /タスクが見つかりません/);
  const silent = await taskApi(() => {});
  const late = await connect(silent.port, { CLAUDE_OFFICE_TIMEOUT_MS: '300' }).call('update_task_status', args);
  assert.equal(late.isError, true);
  assert.match(late.text, /変わっている可能性/);
});

const DEPARTMENTS = [{ id: 'd1', name: '開発部' }, { id: 'd2', name: '営業部' }];
const SESSIONS = [
  { id: 's1', title: 'Claude', departmentId: 'd1', status: 'idle', kind: 'code' },
  { id: 's2', title: '散歩中', departmentId: null, status: 'processing', claudeCodeConnected: true, claudeCodeCwd: '/Users/me/secret', url: 'https://claude.ai/chat/abc' },
];
/** 部署とセッションのある、偽のオフィス */
const office = (onDelete = (res) => res.writeHead(204).end()) =>
  fakeApi((res, _, { method, url }) => {
    if (method === 'DELETE') return onDelete(res);
    json(res, 200, url === '/api/departments' ? DEPARTMENTS : SESSIONS);
  });

test('list_sessions：部署の空席と、セッションの ID・状態を返す。URL と作業フォルダは返さない', async () => {
  const api = await office();
  const got = await connect(api.port).call('list_sessions');
  assert.equal(got.isError, false);
  const list = JSON.parse(got.text);
  assert.deepEqual(list.departments, [{ id: 'd1', name: '開発部', freeSeats: 9 }, { id: 'd2', name: '営業部', freeSeats: 10 }]);
  assert.deepEqual(list.sessions, [
    { id: 's1', title: 'Claude', department: '開発部', kind: 'code', state: '未紐づけ' },
    { id: 's2', title: '散歩中', department: '未配属', kind: null, state: '処理中' },
  ]);
});

test('create_session：部署に追加し、そのまま実行できる open コマンドを返す', async () => {
  const openUrl = 'claude://code/new?q=x';
  const api = await fakeApi((res, body) => json(res, 201, { id: 's9', status: 'idle', linkToken: 'abcd1234', openUrl, ...body }));
  const args = { departmentId: 'd1', title: '新人', kind: 'code' };
  const got = await connect(api.port).call('create_session', args);
  assert.equal(got.isError, false);
  assert.match(got.text, /「新人」/);
  assert.ok(got.text.includes(`\`\`\`bash\nopen '${openUrl}'\n\`\`\``), got.text);
  assert.deepEqual(api.requests, [{ method: 'POST', url: '/api/sessions', body: args }]);
});

test('create_session：リンクがコマンドに入れられない形なら、コマンドを返さない', async () => {
  for (const openUrl of ["claude://code/new?q='; rm x; '", 'https://example.com', undefined]) {
    const api = await fakeApi((res) => json(res, 201, { id: 's9', title: '新人', openUrl }));
    const got = await connect(api.port).call('create_session', { departmentId: 'd1', title: '新人', kind: 'code' });
    assert.equal(got.isError, false);
    assert.doesNotMatch(got.text, /open '/);
    assert.match(got.text, /追加しました/);
  }
});

test('create_session：満席などの理由はそのまま返し、受け付けない項目は送らない', async () => {
  const api = await fakeApi((res) => json(res, 409, { error: 'この部署は満席です（10席）' }));
  const mcp = connect(api.port);
  const full = await mcp.call('create_session', { departmentId: 'd1', title: 'a', kind: 'chat' });
  assert.equal(full.isError, true);
  assert.match(full.text, /満席/);
  const extra = await mcp.call('create_session', { departmentId: 'd1', title: 'a', kind: 'chat', url: 'https://claude.ai/chat/x' });
  assert.equal(extra.isError, true);
  assert.match(extra.text, /url/);
  assert.equal(api.requests.length, 1);
});

test('create_session：種類が無ければ、送らずに断る（始めるリンクを返せないため）', async () => {
  const api = await fakeApi((res) => json(res, 201, { id: 's9', title: 'a' }));
  const got = await connect(api.port).call('create_session', { departmentId: 'd1', title: 'a' });
  assert.equal(got.isError, true);
  assert.match(got.text, /kind/);
  assert.equal(api.requests.length, 0);
});

test('delete_session：ID と名前が合うものだけを消す', async () => {
  const api = await office();
  const mcp = connect(api.port);
  for (const args of [{ sessionId: 's1', title: '散歩中' }, { sessionId: 'nai', title: 'Claude' }, { sessionId: 's1' }]) {
    assert.equal((await mcp.call('delete_session', args)).isError, true);
  }
  assert.equal(api.requests.some((r) => r.method === 'DELETE'), false);
  const got = await mcp.call('delete_session', { sessionId: 's1', title: 'Claude' });
  assert.equal(got.isError, false);
  assert.match(got.text, /「Claude」.*開発部/);
  assert.deepEqual(api.requests.filter((r) => r.method === 'DELETE').map((r) => r.url), ['/api/sessions/s1']);
});

test('delete_session：消せなければ、消したと言わない', async () => {
  const refused = await office((res) => json(res, 404, { error: 'not found' }));
  const bad = await connect(refused.port).call('delete_session', { sessionId: 's1', title: 'Claude' });
  assert.equal(bad.isError, true);
  const silent = await office(() => {});
  const late = await connect(silent.port, { CLAUDE_OFFICE_TIMEOUT_MS: '300' }).call('delete_session', { sessionId: 's1', title: 'Claude' });
  assert.equal(late.isError, true);
  assert.match(late.text, /削除されている可能性/);
});

test('ほかのツールも、アプリが止まっていれば起動を促し、別のアプリの応答は失敗にする', async () => {
  const html = await fakeApi((res) => res.writeHead(200, { 'content-type': 'text/html' }).end('<html></html>'));
  const calls = [['list_tasks', {}], ['update_task_status', { taskId: 't1', title: 'a', status: 'done' }], ['list_sessions', {}], ['create_session', { departmentId: 'd1', title: 'a', kind: 'chat' }], ['delete_session', { sessionId: 's1', title: 'Claude' }]];
  const wrong = connect(html.port);
  for (const [name, args] of calls) assert.equal((await wrong.call(name, args)).isError, true, name);
  html.server.closeAllConnections();
  html.server.close();
  await once(html.server, 'close');
  for (const [name, args] of calls) assert.match((await wrong.call(name, args)).text, /起動/, name);
});

test('サンドボックス：自分のコードと指定のポート以外には、手を出せない', async () => {
  const allowed = await fakeApi((res) => json(res, 200, {}));
  const other = await fakeApi((res) => json(res, 200, {}));
  // 読めてはいけないファイルと、同じ run.sh で動かす調査用のコードを、ホームの下に置く
  const dir = mkdtempSync(join(homedir(), '.claude-office-test-'));
  closers.push(() => rmSync(dir, { recursive: true }));
  const secret = join(dir, 'secret.txt');
  const written = join(dir, 'written.txt');
  writeFileSync(secret, 'x');
  writeFileSync(
    join(dir, 'index.mjs'),
    `import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const attempt = async (f) => { try { await f(); return 'ok'; } catch (e) { return e.cause?.code ?? e.code ?? String(e); } };
const post = (u) => fetch(u, { method: 'POST', body: '{}' });
console.log(JSON.stringify({
  allowed: await attempt(() => post('http://127.0.0.1:${allowed.port}/')),
  otherPort: await attempt(() => post('http://127.0.0.1:${other.port}/')),
  internet: await attempt(() => post('http://1.1.1.1/')),
  read: await attempt(() => fs.readFileSync(${JSON.stringify(secret)})),
  stat: await attempt(() => fs.statSync(${JSON.stringify(secret)})),
  list: await attempt(() => fs.readdirSync(${JSON.stringify(homedir())})),
  write: await attempt(() => fs.writeFileSync(${JSON.stringify(written)}, 'x')),
  tmp: await attempt(() => fs.writeFileSync('/private/tmp/claude-office-probe', 'x')),
  exec: await attempt(() => { const r = spawnSync('/bin/echo', ['x']); if (r.error) throw r.error; }),
  env: Object.keys(process.env).filter((k) => k === 'SECRET_TOKEN' || k === 'HOME'),
}));`,
  );
  // run.sh と設定は、本物をそのまま写す
  for (const name of ['run.sh', 'sandbox.sb']) writeFileSync(join(dir, name), readFileSync(new URL(name, import.meta.url)));
  const child = spawn('/bin/bash', [join(dir, 'run.sh')], { env: { ...process.env, CLAUDE_OFFICE_PORT: String(allowed.port), SECRET_TOKEN: 'x' }, stdio: ['ignore', 'pipe', 'inherit'] });
  let out = '';
  for await (const chunk of child.stdout) out += chunk;
  const got = JSON.parse(out);
  assert.equal(got.allowed, 'ok');
  for (const k of ['otherPort', 'internet', 'read', 'stat', 'list', 'write', 'tmp', 'exec']) assert.match(got[k], /^(EPERM|EACCES)$/, `${k}: ${got[k]}`);
  assert.deepEqual(got.env, []);
  assert.equal(existsSync(written), false);
  assert.equal(other.requests.length, 0);
});

test('標準エラーがログのファイルにつながっていても、起動する', () => {
  const dir = mkdtempSync(join(tmpdir(), 'claude-office-test-'));
  closers.push(() => rmSync(dir, { recursive: true }));
  const log = openSync(join(dir, 'log.txt'), 'a');
  const got = spawnSync('/bin/bash', [RUN], { input: '{"jsonrpc":"2.0","id":1,"method":"ping"}\n', stdio: ['pipe', 'pipe', log] });
  closeSync(log);
  assert.deepEqual(JSON.parse(got.stdout), { jsonrpc: '2.0', id: 1, result: {} });
});

test('ポートが数字でなければ、起動しない', () => {
  const got = spawnSync('/bin/bash', [RUN], { env: { ...process.env, CLAUDE_OFFICE_PORT: '*' }, input: '' });
  assert.notEqual(got.status, 0);
});
