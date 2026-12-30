import { createInterface } from 'node:readline';

/**
 * Claude Desktop の拡張機能（ローカル MCP サーバー。標準入出力で1行1つの JSON-RPC）。
 * company-link スキルから呼ばれ、目印の token を、この Mac のアプリの Webhook に送る。送るのは token だけ。
 */
const API = process.env.CLAUDE_COMPANY_API ?? 'http://localhost:8787';

const TOOL = {
  name: 'link_session',
  title: 'claude-company に紐づける',
  description: 'この会話を claude-company アプリの Claude に紐づける。メッセージに [claude-company:xxxxxxxx] の目印があるとき、返答のはじめに1回だけ呼ぶ。',
  inputSchema: {
    type: 'object',
    properties: { token: { type: 'string', pattern: '^[a-z0-9]{8}$', description: '目印の中の8文字' } },
    required: ['token'],
    additionalProperties: false,
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
};

async function link(token) {
  if (typeof token !== 'string' || !/^[a-z0-9]{8}$/.test(token)) return { ok: false, text: 'token の形が正しくありません' };
  try {
    const res = await fetch(`${API}/api/hooks/link`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token }),
      signal: AbortSignal.timeout(5000),
    });
    const body = await res.json().catch(() => null);
    return res.ok ? { ok: true, text: '受け付けました。本題に進んでください' } : { ok: false, text: body?.error ?? `失敗しました（${res.status}）` };
  } catch {
    return { ok: false, text: 'claude-company アプリに届きませんでした（起動していないようです）' };
  }
}

async function answer({ method, params }) {
  switch (method) {
    case 'initialize':
      return {
        protocolVersion: params?.protocolVersion ?? '2025-06-18',
        capabilities: { tools: {} },
        serverInfo: { name: 'claude-company', version: '1.0.0' },
      };
    case 'ping':
      return {};
    case 'tools/list':
      return { tools: [TOOL] };
    case 'tools/call': {
      if (params?.name !== TOOL.name) return null;
      const { ok, text } = await link(params.arguments?.token);
      return { content: [{ type: 'text', text }], isError: !ok };
    }
    default:
      return null;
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
  const result = await answer(msg);
  const reply = result ? { result } : { error: { code: -32601, message: `使えません: ${msg.method}` } };
  process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id: msg.id, ...reply })}\n`);
});
