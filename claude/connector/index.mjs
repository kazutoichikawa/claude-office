import { createInterface } from 'node:readline';

/**
 * Claude からタスクを作る、ローカルの MCP サーバー（標準入出力で1行1つの JSON-RPC）。
 * この Mac で動いているアプリの POST /api/tasks を呼ぶだけ。入力の規則はサーバー（validateTaskInput）が見る。
 * 標準出力には JSON-RPC しか書かない。直接ではなく、権限を絞る run.sh から起動する
 */
// 接続先はこの Mac の中だけ。run.sh のサンドボックスも、このポートにしかつながせない
const API = `http://127.0.0.1:${process.env.CLAUDE_COMPANY_PORT ?? 8787}`;
const TIMEOUT_MS = Number(process.env.CLAUDE_COMPANY_TIMEOUT_MS ?? 10_000);
const PROTOCOLS = ['2025-06-18', '2025-03-26', '2024-11-05'];
const KIND_LABELS = { research: '調査', work: '作業', build: '実装' };

const TOOL = {
  name: 'create_task',
  title: 'Claude Office にタスクを作る',
  description:
    'Claude Office（この Mac のアプリ）の「タスク」に、タスクを1つ追加する。利用者がタスクの追加を頼んだときに使う。' +
    '追加するだけで、作業は始まらない。期間・参照URL・会議・目安時間は、利用者が言ったか会話から明らかなときだけ入れ、推測で埋めない。',
  inputSchema: {
    type: 'object',
    properties: {
      title: { type: 'string', minLength: 1, maxLength: 80, description: 'タスク名。何をするかがわかる短い文' },
      kind: {
        type: 'string',
        enum: Object.keys(KIND_LABELS),
        description: '種別。内容から選ぶ。research=調査（調べる・比べる・考える）/ work=作業（資料や文書などを作る・整理する）/ build=実装（コードを書く・直す）',
      },
      steps: { type: 'string', maxLength: 5000, description: '手順や、作業に要る背景。この会話を知らない人が読んでもわかるように書く' },
      startDate: { type: 'string', description: '開始日（YYYY-MM-DD）。endDate とそろえて入れる。期日だけがわかっていれば、両方をその日にする' },
      endDate: { type: 'string', description: '終了日＝期日（YYYY-MM-DD）。startDate とそろえて入れる' },
      refUrl: { type: 'string', description: '参照URL（http:// か https:// から始まるもの1つ）' },
      meeting: { type: 'string', maxLength: 100, description: 'タスクが発生した会議の名前' },
      minutes: { type: 'integer', minimum: 1, maximum: 100_000, description: '目安時間（分）' },
    },
    required: ['title', 'kind'],
    additionalProperties: false,
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
};

const failed = (text) => ({ ok: false, text });

async function createTask(input) {
  const unknown = Object.keys(input).filter((k) => !Object.hasOwn(TOOL.inputSchema.properties, k));
  if (unknown.length) return failed(`使えない項目があるので、タスクを作りませんでした：${unknown.join('、')}`);
  let res;
  let body;
  try {
    res = await fetch(`${API}/api/tasks`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    body = await res.text();
  } catch (e) {
    if (e?.cause?.code === 'ECONNREFUSED') return failed('Claude Office に届きませんでした。この Mac でアプリを起動してから、もう一度試してください');
    return failed('Claude Office から返事がありませんでした。タスクが作られている可能性があるので、やり直す前に「タスク」タブを確かめてください');
  }
  let task = null;
  try {
    task = JSON.parse(body);
  } catch {
    // JSON でなければ、下で失敗にする
  }
  if (res.status !== 201 || !task?.id) return failed(`タスクを作れませんでした：${task?.error ?? `Claude Office ではない応答です（${API}、${res.status}）`}`);
  const span = task.startDate ? `${task.startDate}〜${task.endDate}` : '日程なし';
  return { ok: true, text: `Claude Office にタスク「${task.title}」を追加しました（${KIND_LABELS[task.kind]}・TODO・${span}）。作業はまだ始まっていません。「タスク」タブから始められます` };
}

/** 返事の result か error */
async function answer({ method, params }) {
  switch (method) {
    case 'initialize':
      return {
        result: {
          protocolVersion: PROTOCOLS.includes(params?.protocolVersion) ? params.protocolVersion : PROTOCOLS[0],
          capabilities: { tools: {} },
          serverInfo: { name: 'claude-office', version: '1.0.0' },
        },
      };
    case 'ping':
      return { result: {} };
    case 'tools/list':
      return { result: { tools: [TOOL] } };
    case 'tools/call': {
      if (params?.name !== TOOL.name) return { error: { code: -32602, message: `ツールがありません: ${params?.name}` } };
      const { ok, text } = await createTask(params.arguments ?? {});
      return { result: { content: [{ type: 'text', text }], isError: !ok } };
    }
    default:
      return { error: { code: -32601, message: `使えません: ${method}` } };
  }
}

createInterface({ input: process.stdin }).on('line', async (line) => {
  let msg;
  try {
    msg = JSON.parse(line);
  } catch {
    return;
  }
  // id の無いものは通知なので、返事をしない
  if (msg?.id === undefined || typeof msg.method !== 'string') return;
  process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id: msg.id, ...(await answer(msg)) })}\n`);
});
