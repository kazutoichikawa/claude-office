import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { logger } from 'hono/logger';
import { streamSSE } from 'hono/streaming';
import { EventEmitter } from 'node:events';
import { pool, redactedUrl } from './db/client';
import * as repo from './repository';
import type { LedgerKind, NewSessionKind, ProductInput, Session, SessionStatus } from '../src/domain/types';
import { claudeCodeOpenUrl, createLinkToken, findLinkToken, hookCandidates, stateFromHook, type HookInput, isDesktopSessionId } from '../src/domain/sessionState';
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
  | { type: 'session-linked'; session: Session };
const hub = new EventEmitter();
hub.setMaxListeners(0);
const publish = (e: LiveEvent) => hub.emit('event', e);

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
      if (linked) publish({ type: 'session-linked', session: linked });
      return c.json({ matched: pending.id, status, linked: true }, 202);
    }
  }
  logHook(h, status, session?.id ?? null, host);
  if (!session) return c.json({ matched: null, status }, 202);
  await repo.setSessionStatus(session.id, status, host);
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
serve({ fetch: app.fetch, port }, () => {
  console.log(`[api] http://localhost:${port}/api  (db: ${redactedUrl()})`);
});
