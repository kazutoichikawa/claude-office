import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { createInterface } from 'node:readline';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ENTRY = fileURLToPath(new URL('index.mjs', import.meta.url));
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
  return { url: `http://127.0.0.1:${server.address().port}`, requests, server };
}
const json = (res, status, body) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));

/** MCP サーバーを起動する。戻り値の関数に、送るメッセージを渡すと返事が返る */
function connect(api, env = {}) {
  const child = spawn(process.execPath, [ENTRY], { env: { ...process.env, CLAUDE_COMPANY_API: api, ...env }, stdio: ['pipe', 'pipe', 'inherit'] });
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
  const mcp = connect('http://127.0.0.1:9');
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
  const mcp = connect(api.url);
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
  const got = await connect(api.url).create({ title: 'a', kind: 'work', startDate: '2027-01-04' });
  assert.equal(got.isError, true);
  assert.match(got.text, /開始日と終了日を両方入れてください/);
});

test('受け付けない項目があれば、作らずに知らせる', async () => {
  const api = await fakeApi((res) => json(res, 201, {}));
  const got = await connect(api.url).create({ title: 'a', kind: 'work', status: 'done' });
  assert.equal(got.isError, true);
  assert.match(got.text, /status/);
  assert.equal(api.requests.length, 0);
});

test('アプリが止まっていれば、起動を促す', async () => {
  const api = await fakeApi(() => {});
  api.server.close();
  await once(api.server, 'close');
  const got = await connect(api.url).create({ title: 'a', kind: 'work' });
  assert.equal(got.isError, true);
  assert.match(got.text, /起動/);
});

test('返事が来なければ、作られたかもしれないと伝える', async () => {
  const api = await fakeApi(() => {});
  const got = await connect(api.url, { CLAUDE_COMPANY_TIMEOUT_MS: '100' }).create({ title: 'a', kind: 'work' });
  assert.equal(got.isError, true);
  assert.match(got.text, /作られている可能性/);
});

test('別のアプリが答えたら、作ったと言わない', async () => {
  const api = await fakeApi((res) => res.writeHead(200, { 'content-type': 'text/html' }).end('<html></html>'));
  const got = await connect(api.url).create({ title: 'a', kind: 'work' });
  assert.equal(got.isError, true);
});
