import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { logger } from 'hono/logger';
import { streamSSE } from 'hono/streaming';
import { EventEmitter } from 'node:events';
import { pool, redactedUrl } from './db/client';
import * as repo from './repository';
import { FlowRunner } from './flow';
import { notifyNtfy, ntfyConfigured, publicBaseUrl } from './notify';
import { approvalPage, messagePage } from './approvalPage';
import { execFile } from 'node:child_process';
import { detectSkillUse, startNodes, stepMode, validateFlow, type FlowRun } from '../src/domain/flow';
import { readdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import type { LedgerKind, NewSessionKind, ProductInput, Session, SessionStatus } from '../src/domain/types';
import { claudeCodeOpenUrl, createLinkToken, desktopOpenUrl, findLinkToken, hookCandidates, stateFromHook, type HookInput, isDesktopSessionId } from '../src/domain/sessionState';
import { CLAUDE_COLORS, DEPARTMENT_COLORS, nextFreeCell, parseClaudeUrl, randomClaudeColor, SEATS_PER_DEPARTMENT, validateClaudeName, validateDepartmentName, validateDepartmentOrder, validateLedgerInput, validateProductInput } from '../src/domain/rules';

const app = new Hono().basePath('/api');
app.use(logger());

app.onError((err, c) => {
  console.error(err);
  return c.json({ error: err.message }, 500);
});

app.get('/health', async (c) => {
  const { rows } = await pool.query<{ now: string; db: string }>('SELECT now() AS now, current_database() AS db');
  return c.json({ ok: true, ...rows[0] });
});

app.get('/departments', async (c) => c.json(await repo.listDepartments()));

/** Claude プロジェクトの紐づけ { url }（https://claude.ai/…）。{ url: null } で解除 */
app.put('/departments/:id/claude-project', async (c) => {
  const id = c.req.param('id');
  const body = await c.req.json().catch(() => null);
  if (body?.url === null) {
    const dept = await repo.linkClaudeProject(id, null);
    return dept ? c.json(dept) : c.json({ error: '部署が見つかりません' }, 404);
  }
  const check = parseClaudeUrl(body?.url);
  if (!check.ok) return c.json({ error: check.error }, 400);
  const other = await repo.findDepartmentByClaudeProject(check.url);
  if (other && other.id !== id) {
    return c.json({ error: `このプロジェクトはすでに「${other.name}」に紐づいています` }, 409);
  }
  const dept = await repo.linkClaudeProject(id, check.url);
  return dept ? c.json(dept) : c.json({ error: '部署が見つかりません' }, 404);
});

/**
 * 部署の作成 { name }。
 * 位置はオフィスの空いている区画（左上から右・下の順）、色と台本は既存の部署数から順に割り当てる。
 */
app.post('/departments', async (c) => {
  const body = await c.req.json().catch(() => null);
  const check = validateDepartmentName(body?.name);
  if (!check.ok) return c.json({ error: check.error }, 400);
  const existing = await repo.listDepartments();
  const scenarios = await repo.listScenarios();
  if (!scenarios.length) return c.json({ error: '台本（scenarios）がありません。db:seed を流してください' }, 500);
  const cell = nextFreeCell(existing);
  const dept = await repo.createDepartment({
    id: `dept-${crypto.randomUUID().slice(0, 8)}`,
    name: check.name,
    color: DEPARTMENT_COLORS[existing.length % DEPARTMENT_COLORS.length],
    col: cell.col,
    row: cell.row,
    scenarioId: scenarios[existing.length % scenarios.length].id,
  });
  return c.json(dept, 201);
});

/** 部署の削除。その部署のセッションも消える（Claude Desktop 側は消えない） */
app.delete('/departments/:id', async (c) =>
  (await repo.deleteDepartment(c.req.param('id'))) ? c.body(null, 204) : c.json({ error: '部署が見つかりません' }, 404),
);

/** 部署の並び替え { ids }（今ある部署の ID をすべて、新しい順に）。左の列から上・下の区画へ置き直し、部署一覧を返す */
app.put('/departments/order', async (c) => {
  const body = await c.req.json().catch(() => null);
  const existing = await repo.listDepartments();
  const check = validateDepartmentOrder(body?.ids, existing.map((d) => d.id));
  if (!check.ok) return c.json({ error: check.error }, 400);
  return c.json(await repo.reorderDepartments(check.value));
});

// ---------- フロー（部署内のセッションをつなぎ、スキルを順に実行する） ----------

/** その部署でフローに入れられるセッション（Code は自動、URL のあるセッションは承認で動かす） */
const flowSessionsOf = async (departmentId: string) =>
  (await repo.listSessions()).filter((s) => s.departmentId === departmentId && stepMode(s) !== null);
/** その部署で Claude Code と連携済み（作業フォルダも分かっている）のセッション（スキルの候補に使う） */
const codeSessionsOf = async (departmentId: string) =>
  (await repo.listSessions()).filter((s) => s.departmentId === departmentId && s.claudeCodeSessionId && s.claudeCodeCwd);

/** 部署のフロー。eligible はフローに入れられるセッション、modes は自動（Code）か承認か、webhooks は各工程の Webhook の URL */
app.get('/departments/:id/flow', async (c) => {
  const id = c.req.param('id');
  const [flow, eligible] = await Promise.all([repo.getFlow(id), flowSessionsOf(id)]);
  return c.json({
    ...flow,
    eligible: eligible.map((s) => s.id),
    // 自動（Code）と承認（それ以外）の別、各工程の Webhook の URL
    modes: Object.fromEntries(eligible.map((s) => [s.id, stepMode(s)])),
    webhooks: Object.fromEntries(flow.steps.map((st) => [st.sessionId, flows.webhookUrl(st.webhookToken!)])),
    notify: ntfyConfigured(),
  });
});

/** フローを保存 { steps: [{ sessionId, skill, args }], edges: [{ from, to }] } */
app.put('/departments/:id/flow', async (c) => {
  const id = c.req.param('id');
  if (!(await repo.departmentExists(id))) return c.json({ error: '部署が見つかりません' }, 404);
  const check = validateFlow(await c.req.json().catch(() => null), (await flowSessionsOf(id)).map((s) => s.id));
  if (!check.ok) return c.json({ error: check.error }, 400);
  return c.json(await repo.saveFlow(id, check.value));
});

/** フローを実行（入ってくる矢印の無い工程をすべて始める） */
app.post('/departments/:id/flow/run', async (c) => {
  const flow = await repo.getFlow(c.req.param('id'));
  const starts = startNodes(flow.steps.map((s) => s.sessionId), flow.edges);
  if (!starts.length) return c.json({ error: 'スキルを決めたセッションがありません' }, 400);
  for (const sessionId of starts) void flows.dispatch({ sessionId, trigger: 'manual', parentRunId: null });
  return c.json({ started: starts }, 202);
});

app.get('/departments/:id/flow/runs', async (c) => c.json(await repo.listFlowRuns(c.req.param('id'))));

/** スキルの候補：~/.claude/skills、部署のセッションの作業フォルダの .claude/skills、フックで使われたスキル */
app.get('/departments/:id/skills', async (c) => {
  const dirs = [
    path.join(homedir(), '.claude', 'skills'),
    ...(await codeSessionsOf(c.req.param('id'))).map((s) => path.join(s.claudeCodeCwd!, '.claude', 'skills')),
  ];
  const names = new Set(seenSkills);
  for (const dir of new Set(dirs)) {
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const e of entries) if (e.isDirectory() && !e.name.startsWith('.')) names.add(e.name);
  }
  return c.json([...names].sort());
});

/** 部署名の変更 { name } */
app.patch('/departments/:id', async (c) => {
  const body = await c.req.json().catch(() => null);
  const check = validateDepartmentName(body?.name);
  if (!check.ok) return c.json({ error: check.error }, 400);
  const dept = await repo.renameDepartment(c.req.param('id'), check.name);
  return dept ? c.json(dept) : c.json({ error: '部署が見つかりません' }, 404);
});
app.get('/scenarios', async (c) => c.json(await repo.listScenarios()));
app.get('/products', async (c) => c.json(await repo.listProducts()));

const DUPLICATE_PRODUCT = 'この部署には同じ名前のプロダクトがあります';

/** プロダクトの作成 { departmentId, name, description?, targetRevenue?, url? } */
app.post('/products', async (c) => {
  const body = await c.req.json().catch(() => null);
  if (typeof body?.departmentId !== 'string') return c.json({ error: 'departmentId は必須です' }, 400);
  const check = validateProductInput(body, false);
  if (!check.ok) return c.json({ error: check.error }, 400);
  const res = await repo.createProduct(body.departmentId, check.value as ProductInput);
  if (res === 'no-department') return c.json({ error: '部署が見つかりません' }, 404);
  if (res === 'duplicate') return c.json({ error: DUPLICATE_PRODUCT }, 409);
  return c.json(res, 201);
});

/** プロダクトの編集（送った項目だけ更新） */
app.patch('/products/:id', async (c) => {
  const check = validateProductInput(await c.req.json().catch(() => null), true);
  if (!check.ok) return c.json({ error: check.error }, 400);
  const res = await repo.updateProduct(c.req.param('id'), check.value);
  if (res === 'duplicate') return c.json({ error: DUPLICATE_PRODUCT }, 409);
  return res ? c.json(res) : c.json({ error: 'プロダクトが見つかりません' }, 404);
});

/** プロダクトの削除（費用・売上実績も消える） */
app.delete('/products/:id', async (c) =>
  (await repo.deleteProduct(c.req.param('id'))) ? c.body(null, 204) : c.json({ error: 'プロダクトが見つかりません' }, 404),
);

/** 費用（costs）・売上実績（sales）の行。kind がそれ以外なら null */
const ledgerKind = (k: string): LedgerKind | null => (k === 'costs' || k === 'sales' ? k : null);
const ledgerLabel = (k: LedgerKind) => (k === 'costs' ? '費用項目' : '売上項目');
const ROW_NOT_FOUND = '行が見つかりません';

/** 行の追加 { item, amount } */
app.post('/products/:id/:kind', async (c) => {
  const kind = ledgerKind(c.req.param('kind'));
  if (!kind) return c.json({ error: 'Not Found' }, 404);
  const check = validateLedgerInput(await c.req.json().catch(() => null), ledgerLabel(kind));
  if (!check.ok) return c.json({ error: check.error }, 400);
  const row = await repo.addLedgerRow(kind, c.req.param('id'), check.value);
  return row ? c.json(row, 201) : c.json({ error: 'プロダクトが見つかりません' }, 404);
});

/** 行の編集 { item, amount } */
app.patch('/products/:id/:kind/:rowId', async (c) => {
  const kind = ledgerKind(c.req.param('kind'));
  if (!kind) return c.json({ error: 'Not Found' }, 404);
  const check = validateLedgerInput(await c.req.json().catch(() => null), ledgerLabel(kind));
  if (!check.ok) return c.json({ error: check.error }, 400);
  const row = await repo.updateLedgerRow(kind, c.req.param('id'), c.req.param('rowId'), check.value);
  return row ? c.json(row) : c.json({ error: ROW_NOT_FOUND }, 404);
});

/** 行の削除 */
app.delete('/products/:id/:kind/:rowId', async (c) => {
  const kind = ledgerKind(c.req.param('kind'));
  if (!kind) return c.json({ error: 'Not Found' }, 404);
  return (await repo.deleteLedgerRow(kind, c.req.param('id'), c.req.param('rowId')))
    ? c.body(null, 204)
    : c.json({ error: ROW_NOT_FOUND }, 404);
});
app.get('/sessions', async (c) => c.json(await repo.listSessions()));

const STATUSES: SessionStatus[] = ['idle', 'processing', 'awaiting_approval', 'awaiting_input'];
const NEW_SESSION_KINDS: NewSessionKind[] = ['code', 'chat', 'cowork'];

/** 画面へのお知らせ（Server-Sent Events で配る） */
export type LiveEvent =
  | { type: 'session-status'; sessionId: string; status: SessionStatus; claudeDesktopSessionId?: string }
  /** 作成した Code のセッションが、送信された Claude Code のセッションに結びついた（url なども変わる） */
  | { type: 'session-linked'; session: Session }
  /** フローの工程の実行が始まった・終わった */
  | { type: 'flow-run'; run: FlowRun };
const hub = new EventEmitter();
hub.setMaxListeners(0);
const publish = (e: LiveEvent) => hub.emit('event', e);

/** フローの工程を動かす（裏実行と、手で使い終えたときの検知） */
const flows = new FlowRunner({
  publish: (run) => publish({ type: 'flow-run', run }),
  baseUrl: () => publicBaseUrl(Number(process.env.API_PORT ?? 8787)),
  notify: (n) => notifyNtfy(n),
});

// ---------- Webhook と承認ページ（同じ Wi-Fi のスマホ・セッションから叩く。推測できないトークン付きの URL だけ） ----------

/** 工程の完了を知らせる Webhook。本文（text、または JSON の { result }）を結果として次の工程へ渡す */
app.post('/flow/hook/:token', async (c) => {
  const type = c.req.header('content-type') ?? '';
  const raw = await c.req.text().catch(() => '');
  let result = raw;
  if (type.includes('application/json')) {
    try {
      const j = JSON.parse(raw) as { result?: unknown };
      result = typeof j.result === 'string' ? j.result : raw;
    } catch {
      // そのまま文字として受け取る
    }
  }
  const res = await flows.completeFromWebhook(c.req.param('token'), result.slice(0, 20000));
  if (res === 'not-found') return c.json({ error: 'この Webhook の工程が見つかりません' }, 404);
  if (res === 'busy') return c.json({ error: 'この工程はアプリが実行中です' }, 409);
  return c.json({ ok: true });
});

/** 承認ページ（スマホ向けの HTML） */
app.get('/flow/approve/:token', async (c) => {
  const token = c.req.param('token');
  const run = await repo.findRunByApprovalToken(token);
  if (!run) return c.html(messagePage('見つかりません', 'この承認ページは無効です。'), 404);
  const session = await repo.getSession(run.sessionId);
  const dept = (await repo.listDepartments()).find((d) => d.id === run.departmentId);
  return c.html(approvalPage({ run, session, department: dept?.name ?? '', token }));
});

/** 承認ページの操作：start=開いた / open-mac=Mac の Desktop で開く / complete=完了にする / cancel=取り消す */
app.post('/flow/approve/:token/:action', async (c) => {
  const token = c.req.param('token');
  const run = await repo.findRunByApprovalToken(token);
  if (!run) return c.json({ error: '見つかりません' }, 404);
  const back = `/api/flow/approve/${encodeURIComponent(token)}`;
  const open = run.status === 'waiting' || run.status === 'running';
  switch (c.req.param('action')) {
    case 'start':
      if (open) await flows.markStarted(run);
      return c.json({ ok: true });
    case 'open-mac': {
      const session = await repo.getSession(run.sessionId);
      if (!session?.url || process.platform !== 'darwin') return c.json({ error: '開けません' }, 400);
      if (open) await flows.markStarted(run);
      execFile('open', [desktopOpenUrl(session.url)]);
      return c.json({ ok: true });
    }
    case 'complete': {
      if (!open) return c.redirect(back);
      const form = await c.req.parseBody().catch(() => ({}) as Record<string, unknown>);
      const result = typeof form.result === 'string' ? form.result.slice(0, 20000) : '';
      await flows.complete(run, result);
      return c.html(messagePage('完了にしました', '次の工程へ進みます。このページは閉じてかまいません。'));
    }
    case 'cancel':
      if (open) await flows.cancel(run);
      return c.html(messagePage('取り消しました', 'この工程で止めました。'));
    default:
      return c.json({ error: 'Not Found' }, 404);
  }
});
/** フックで使われたのを見たスキル（フロー編集の候補に出す） */
const seenSkills = new Set<string>();

/** 画面がつなぎっぱなしにして、セッションの状態の変化を受け取る */
app.get('/events', (c) =>
  streamSSE(c, async (stream) => {
    const send = (e: LiveEvent) => void stream.writeSSE({ event: e.type, data: JSON.stringify(e) });
    hub.on('event', send);
    stream.onAbort(() => {
      hub.off('event', send);
    });
    while (!stream.aborted) {
      await stream.writeSSE({ event: 'ping', data: '' });
      await stream.sleep(25_000);
    }
  }),
);

/**
 * Claude Code のフックの受け口。フックの JSON（標準入力の中身）をそのまま POST する。
 * 対象のセッションは ?session=<このアプリのセッション ID>、無ければフックの session_id を URL に含むセッション。
 * フックを止めないよう、対象が無くても 202 を返す。
 */
/** 直近に届いたフック（デバッグ用。GET /api/hooks/recent で見る） */
type HookLog = {
  at: string;
  event: unknown;
  notificationType?: unknown;
  sessionId: unknown;
  hostSessionId?: string;
  cwd?: unknown;
  status: SessionStatus | null;
  matched: string | null;
};
const recentHooks: HookLog[] = [];
const logHook = (
  h: (HookInput & { cwd?: unknown }) | null,
  status: SessionStatus | null,
  matched: string | null,
  hostSessionId?: string,
) => {
  recentHooks.unshift({
    at: new Date().toISOString(),
    event: h?.hook_event_name,
    notificationType: h?.notification_type,
    sessionId: h?.session_id,
    ...(hostSessionId ? { hostSessionId } : {}),
    cwd: h?.cwd,
    status,
    matched,
  });
  recentHooks.length = Math.min(recentHooks.length, 100);
};
app.get('/hooks/recent', (c) => c.json(recentHooks));

/** 連携先として選べる Claude Code のセッション（直近にフックを送ってきたもの。サーバーを再起動すると空になる） */
app.get('/hooks/candidates', (c) => c.json(hookCandidates(recentHooks)));

app.post('/hooks', async (c) => {
  const h = (await c.req.json().catch(() => null)) as (HookInput & { cwd?: unknown }) | null;
  const status = h ? stateFromHook(h) : null;
  const usedSkill = h ? detectSkillUse(h) : null;
  if (usedSkill) seenSkills.add(usedSkill);
  // Claude Desktop の Code セッションなら、フックの URL に ?host_session=local_… が付いてくる
  const hostQ = c.req.query('host_session');
  const host = isDesktopSessionId(hostQ) ? hostQ : undefined;
  if (!h || !status) {
    logHook(h, status, null, host);
    return c.json({ matched: null, status: null }, 202);
  }
  const explicit = c.req.query('session');
  // 対象：?session= → 連携した Claude Code のセッション ID → URL に session_id を含むセッション
  const session = explicit
    ? await repo.getSession(explicit)
    : typeof h.session_id === 'string'
      ? ((await repo.findSessionByClaudeCodeSessionId(h.session_id)) ?? (await repo.findSessionByClaudeSessionId(h.session_id)))
      : null;
  // 作成した Code のセッション：最初のメッセージの目印 [claude-company:<token>] で結びつける
  if (!session && typeof h.session_id === 'string') {
    const token = findLinkToken((h as { prompt?: unknown }).prompt);
    const pending = token ? await repo.findSessionByLinkToken(token) : null;
    if (pending) {
      const url = claudeCodeOpenUrl({ claudeCodeSessionId: h.session_id, claudeDesktopSessionId: host })!;
      const linked = await repo.completeCodeLink(pending.id, {
        claudeCodeSessionId: h.session_id,
        claudeDesktopSessionId: host ?? null,
        url,
        status,
      });
      logHook(h, status, pending.id, host);
      if (typeof h.cwd === 'string') await repo.setSessionCwd(pending.id, h.cwd);
      if (linked) publish({ type: 'session-linked', session: linked });
      return c.json({ matched: pending.id, status, linked: true }, 202);
    }
  }
  logHook(h, status, session?.id ?? null, host);
  if (!session) return c.json({ matched: null, status }, 202);
  await repo.setSessionStatus(session.id, status, host);
  // 作業フォルダ（フローの裏実行に使う）と、手でスキルを使い終えたかの検知
  if (typeof h.cwd === 'string' && h.cwd !== session.claudeCodeCwd) await repo.setSessionCwd(session.id, h.cwd);
  await flows.onHook(session.id, h).catch((e) => console.error('[flow] フックの処理に失敗しました', e));
  const hostChanged = !!host && host !== session.claudeDesktopSessionId;
  if (session.status !== status || !session.claudeCodeConnected || hostChanged) {
    publish({ type: 'session-status', sessionId: session.id, status, ...(host ? { claudeDesktopSessionId: host } : {}) });
  }
  return c.json({ matched: session.id, status }, 202);
});

/** セッション作成。部署の席（SEATS_PER_DEPARTMENT 席）が埋まっていたら 409 */
app.post('/sessions', async (c) => {
  const body = await c.req.json().catch(() => null);
  if (!body || typeof body.departmentId !== 'string') {
    return c.json({ error: 'departmentId は必須です' }, 400);
  }
  const name = validateClaudeName(body.title);
  if (!name.ok) return c.json({ error: name.error }, 400);
  body.title = name.name;
  // 色は指定が候補色ならそれ、なければランダム
  body.color = typeof body.color === 'string' && CLAUDE_COLORS.includes(body.color) ? body.color : randomClaudeColor();
  if (body.url !== undefined && body.url !== null) {
    const check = parseClaudeUrl(body.url);
    if (!check.ok) return c.json({ error: check.error }, 400);
    body.url = check.url;
  }
  if (body.status !== undefined && !STATUSES.includes(body.status)) {
    return c.json({ error: `status は ${STATUSES.join(' / ')} のいずれか` }, 400);
  }
  if (!(await repo.departmentExists(body.departmentId))) {
    return c.json({ error: '部署が見つかりません' }, 404);
  }
  if ((await repo.countSessions(body.departmentId)) >= SEATS_PER_DEPARTMENT) {
    return c.json({ error: `この部署は満席です（${SEATS_PER_DEPARTMENT}席）` }, 409);
  }
  // 種類（任意）。Code なら、送信されたセッションと結びつける目印を発行する
  const kind: NewSessionKind | undefined = body.kind;
  if (kind !== undefined && !NEW_SESSION_KINDS.includes(kind)) {
    return c.json({ error: `kind は ${NEW_SESSION_KINDS.join(' / ')} のいずれか` }, 400);
  }
  const linkToken = kind === 'code' && !body.url ? createLinkToken() : undefined;
  const session = await repo.createSession({ ...body, kind, linkToken });
  return c.json(linkToken ? { ...session, linkToken } : session, 201);
});

/** Claude の名前の変更 { title } */
app.patch('/sessions/:id', async (c) => {
  const body = await c.req.json().catch(() => null);
  const name = validateClaudeName(body?.title);
  if (!name.ok) return c.json({ error: name.error }, 400);
  const session = await repo.renameSession(c.req.param('id'), name.name);
  return session ? c.json(session) : c.json({ error: 'セッションが見つかりません' }, 404);
});

/** Claude（chat/cowork）のセッションを紐づけ { url }（https://claude.ai/…）。{ url: null } で解除 */
app.put('/sessions/:id/claude-session', async (c) => {
  const id = c.req.param('id');
  const body = await c.req.json().catch(() => null);
  if (body?.url === null) {
    const session = await repo.linkSessionUrl(id, null);
    return session ? c.json(session) : c.json({ error: 'セッションが見つかりません' }, 404);
  }
  const check = parseClaudeUrl(body?.url);
  if (!check.ok) return c.json({ error: check.error }, 400);
  const other = await repo.findSessionByUrl(check.url);
  if (other && other.id !== id) {
    return c.json({ error: 'この URL はすでに別の Claude に紐づいています' }, 409);
  }
  const session = await repo.linkSessionUrl(id, check.url);
  return session ? c.json(session) : c.json({ error: 'セッションが見つかりません' }, 404);
});

/**
 * Claude Code のセッションと連携 { claudeCodeSessionId }（フックの session_id）。{ claudeCodeSessionId: null } で解除。
 * 連携すると、そのセッションの直近の状態から始めて、以降はフックで変わる。別の Claude に連携済みなら 409
 */
app.put('/sessions/:id/claude-code', async (c) => {
  const id = c.req.param('id');
  const body = await c.req.json().catch(() => null);
  const ccId = body?.claudeCodeSessionId;
  if (ccId !== null && (typeof ccId !== 'string' || !/^[0-9A-Za-z_-]{8,100}$/.test(ccId))) {
    return c.json({ error: 'Claude Code のセッションを選んでください' }, 400);
  }
  if (ccId) {
    const other = await repo.findSessionByClaudeCodeSessionId(ccId);
    if (other && other.id !== id) return c.json({ error: 'この Claude Code のセッションはすでに別の Claude と連携しています' }, 409);
  }
  const candidate = ccId ? hookCandidates(recentHooks).find((h) => h.claudeCodeSessionId === ccId) : undefined;
  const status = candidate?.status || 'idle';
  const session = await repo.linkClaudeCode(id, ccId, status, candidate?.hostSessionId ?? null);
  if (!session) return c.json({ error: 'セッションが見つかりません' }, 404);
  // 一覧の「連携済み」を更新する
  for (const h of recentHooks) {
    if (h.sessionId === ccId) h.matched = session.id;
    else if (h.matched === session.id) h.matched = null;
  }
  return c.json(session);
});

app.delete('/sessions/:id', async (c) =>
  (await repo.deleteSession(c.req.param('id'))) ? c.body(null, 204) : c.json({ error: 'not found' }, 404),
);

const port = Number(process.env.API_PORT ?? 8787);
// 前回のサーバーで実行中のまま残った工程は失敗にする
void repo.failStaleFlowRuns().catch((e) => console.error('[flow] 中断した記録の整理に失敗しました', e));

serve({ fetch: app.fetch, port }, () => {
  console.log(`[api] http://localhost:${port}/api  (db: ${redactedUrl()})`);
});
