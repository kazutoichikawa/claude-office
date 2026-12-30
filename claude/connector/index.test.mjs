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

/** 偽の API。受け取った本文を requests にためる */
async function fakeApi(handler) {
  const requests = [];
  const server = createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    requests.push({ method: req.method, url: req.url, body: JSON.parse(raw) });
    handler(res, requests.at(-1).body);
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
  const child = spawn('/bin/bash', [RUN], { env: { ...process.env, CLAUDE_COMPANY_PORT: String(port), ...env }, stdio: ['pipe', 'pipe', 'inherit'] });
  closers.push(() => child.kill());
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  let id = 0;
  const request = async (method, params) => {
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params })}\n`);
    const reply = JSON.parse((await lines.next()).value);
    assert.equal(reply.id, id);
    return reply;
  };
  const create = async (args) => {
    const { result } = await request('tools/call', { name: 'create_task', arguments: args });
    return { isError: result.isError, text: result.content[0].text };
  };
  return { request, create, write: (line) => child.stdin.write(`${line}\n`) };
}

test('つなぐと、create_task だけを知らせる。通知と壊れた行には返事をしない', async () => {
  const mcp = connect(9);
  const init = await mcp.request('initialize', { protocolVersion: '2025-03-26', capabilities: {} });
  assert.equal(init.result.protocolVersion, '2025-03-26');
  assert.equal((await mcp.request('initialize', { protocolVersion: '1999-01-01' })).result.protocolVersion, '2025-06-18');
  mcp.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }));
  mcp.write('{');
  mcp.write('null');
  const { tools } = (await mcp.request('tools/list')).result;
  assert.deepEqual(tools.map((t) => t.name), ['create_task']);
  assert.deepEqual(tools[0].inputSchema.required, ['title', 'kind']);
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
  const got = await connect(api.port, { CLAUDE_COMPANY_TIMEOUT_MS: '100' }).create({ title: 'a', kind: 'work' });
  assert.equal(got.isError, true);
  assert.match(got.text, /作られている可能性/);
});

test('別のアプリが答えたら、作ったと言わない', async () => {
  const api = await fakeApi((res) => res.writeHead(200, { 'content-type': 'text/html' }).end('<html></html>'));
  const got = await connect(api.port).create({ title: 'a', kind: 'work' });
  assert.equal(got.isError, true);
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
  const child = spawn('/bin/bash', [join(dir, 'run.sh')], { env: { ...process.env, CLAUDE_COMPANY_PORT: String(allowed.port), SECRET_TOKEN: 'x' }, stdio: ['ignore', 'pipe', 'inherit'] });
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
  const got = spawnSync('/bin/bash', [RUN], { env: { ...process.env, CLAUDE_COMPANY_PORT: '*' }, input: '' });
  assert.notEqual(got.status, 0);
});
