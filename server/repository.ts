import { and, asc, count, desc, eq, inArray, isNotNull, isNull, like, max, ne, or, sql } from 'drizzle-orm';
import { idFromUrl } from '@/domain/desktopSync';
import { cellOf } from '@/domain/rules';
import { createLinkToken } from '@/domain/sessionState';
import type { Department, LedgerKind, LedgerRow, NewSessionKind, Product, ProductInput, Scenario, Session, SessionStatus, Task, TaskFile, TaskInput } from '@/domain/types';
import { TASK_FILES_MAX } from '@/domain/taskFiles';
import { taskFilePath } from '@server/lib/taskFiles';
import { db } from '@server/db/client';
import { departments, dismissedSessions, flowEdges, flowRuns, flowSteps, productCosts, products, productSales, scenarios, sessions, taskFiles, tasks, ticketConnections, ticketLinks } from '@server/db/schema';
import type { TicketConnection, TicketLink } from '@/domain/ticket';
import type { DepartmentFlow, FlowRun, FlowTrigger } from '@/domain/flow';

/** DB の行 ⇄ ドメイン型の変換をここに閉じ込める */

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * まとめて書き込む（途中で失敗したら全部取り消す）。fn の中では await せず、.all() / .get() / .run() で実行する。
 * 途中でほかの処理が割り込まず、最初から書き込みの順番を取る（immediate）ので、確かめてから書くまでに中身が変わらない
 */
const transact = <T>(fn: (tx: Tx) => T extends Promise<unknown> ? never : T) => db.transaction(fn, { behavior: 'immediate' });

const toDepartment = (d: typeof departments.$inferSelect): Department => ({
  id: d.id, name: d.name, color: d.color, col: d.gridCol, row: d.gridRow, scenarioId: d.scenarioId, claudeProjectUrl: d.claudeProjectUrl,
});

export async function listDepartments(): Promise<Department[]> {
  const rows = await db.select().from(departments).orderBy(asc(departments.gridCol), asc(departments.gridRow));
  return rows.map(toDepartment);
}

/** Claude プロジェクトの紐づけ（null で解除）。部署が無ければ null */
export async function linkClaudeProject(id: string, claudeProjectUrl: string | null): Promise<Department | null> {
  const [row] = await db.update(departments).set({ claudeProjectUrl }).where(eq(departments.id, id)).returning();
  return row ? toDepartment(row) : null;
}

export async function findDepartmentByClaudeProject(claudeProjectUrl: string): Promise<Department | null> {
  const [row] = await db.select().from(departments).where(eq(departments.claudeProjectUrl, claudeProjectUrl));
  return row ? toDepartment(row) : null;
}

/** 部署を作る（位置・色・台本はサーバーで決める） */
export async function createDepartment(input: {
  id: string; name: string; color: string; col: number; row: number; scenarioId: string;
}): Promise<Department> {
  const [row] = await db
    .insert(departments)
    .values({ id: input.id, name: input.name, color: input.color, gridCol: input.col, gridRow: input.row, scenarioId: input.scenarioId })
    .returning();
  return toDepartment(row);
}

/** 部署を削除する（その部署のセッションも消える：ON DELETE CASCADE）。無ければ false */
export async function deleteDepartment(id: string): Promise<boolean> {
  return transact((tx) => {
    dismiss(tx, tx.select().from(sessions).where(eq(sessions.departmentId, id)).all());
    const rows = tx.delete(departments).where(eq(departments.id, id)).returning({ id: departments.id }).all();
    return rows.length > 0;
  });
}

/**
 * 部署を並び替える（ids の順に、左の列から上・下の区画へ置き直す）。並び替え後の部署一覧を返す。
 * (grid_col, grid_row) の UNIQUE とぶつからないよう、先に全部を下へずらしてから置き直す
 */
export async function reorderDepartments(ids: string[]): Promise<Department[]> {
  transact((tx) => {
    tx.update(departments).set({ gridRow: sql`${departments.gridRow} + 1000000` }).run();
    for (const [i, id] of ids.entries()) {
      const { col, row } = cellOf(i);
      tx.update(departments).set({ gridCol: col, gridRow: row }).where(eq(departments.id, id)).run();
    }
  });
  return listDepartments();
}

/** 部署名を変更。部署が無ければ null */
export async function renameDepartment(id: string, name: string): Promise<Department | null> {
  const [row] = await db.update(departments).set({ name }).where(eq(departments.id, id)).returning();
  return row ? toDepartment(row) : null;
}

const toSession = (r: typeof sessions.$inferSelect): Session => ({
  id: r.id, title: r.title, color: r.color, departmentId: r.departmentId, status: r.status, ...(r.url ? { url: r.url } : {}),
  claudeCodeConnected: r.lastHookAt !== null,
  ...(r.autoTitle ? { autoTitle: true } : {}),
  ...(r.claudeCodeSessionId ? { claudeCodeSessionId: r.claudeCodeSessionId } : {}),
  ...(r.claudeDesktopSessionId ? { claudeDesktopSessionId: r.claudeDesktopSessionId } : {}),
  ...(r.kind ? { kind: r.kind } : {}),
  ...(r.claudeCodeCwd ? { claudeCodeCwd: r.claudeCodeCwd } : {}),
});

/** Claude Code のセッションの作業フォルダ（フックの cwd）を記録する */
export async function setSessionCwd(id: string, cwd: string): Promise<void> {
  await db.update(sessions).set({ claudeCodeCwd: cwd }).where(eq(sessions.id, id));
}

export async function listSessions(): Promise<Session[]> {
  const rows = await db.select().from(sessions).orderBy(asc(sessions.createdAt), asc(sessions.id));
  return rows.map(toSession);
}

export async function departmentExists(id: string): Promise<boolean> {
  const rows = await db.select({ id: departments.id }).from(departments).where(eq(departments.id, id));
  return rows.length > 0;
}

export async function countSessions(departmentId: string): Promise<number> {
  const [row] = await db.select({ n: count() }).from(sessions).where(eq(sessions.departmentId, departmentId));
  return row.n;
}

export async function createSession(input: {
  id?: string; title: string; color: string; departmentId: string | null; status?: SessionStatus; url?: string;
  kind?: NewSessionKind; linkToken?: string;
}): Promise<Session> {
  const [row] = await db
    .insert(sessions)
    .values({
      id: input.id, title: input.title, color: input.color, departmentId: input.departmentId, status: input.status, url: input.url,
      kind: input.kind, linkToken: input.linkToken,
    })
    .returning();
  return toSession(row);
}

/** まだ始まっていないセッションの種類を変える */
export async function setSessionKind(id: string, kind: NewSessionKind): Promise<Session | null> {
  const [row] = await db.update(sessions).set({ kind }).where(eq(sessions.id, id)).returning();
  return row ? toSession(row) : null;
}

/** 紐づけ待ちの目印。まだ無ければ発行する（前に開いた下書きからでも結びつくよう、あるものは変えない） */
export async function ensureLinkToken(id: string): Promise<string> {
  const [row] = await db.select({ linkToken: sessions.linkToken }).from(sessions).where(eq(sessions.id, id));
  if (row?.linkToken) return row.linkToken;
  const linkToken = createLinkToken();
  await db.update(sessions).set({ linkToken }).where(eq(sessions.id, id));
  return linkToken;
}

/** 紐づけ待ちの目印でセッションを探す */
export async function findSessionByLinkToken(linkToken: string): Promise<Session | null> {
  const [row] = await db.select().from(sessions).where(eq(sessions.linkToken, linkToken));
  return row ? toSession(row) : null;
}

/**
 * 作成した Code のセッションを、送信された Claude Code のセッションに結びつける。
 * 連携（session_id・Desktop の ID・状態）と url を一度に設定し、目印を消す。無ければ null
 */
export async function completeCodeLink(
  id: string,
  link: { claudeCodeSessionId: string; claudeDesktopSessionId: string | null; url: string; status: SessionStatus },
): Promise<Session | null> {
  const [row] = await db
    .update(sessions)
    .set({ ...link, lastHookAt: new Date(), linkToken: null })
    .where(eq(sessions.id, id))
    .returning();
  return row ? toSession(row) : null;
}

/** セッションに Claude（chat/cowork）のセッション URL を紐づける（null で解除）。紐づいたら目印は消す。無ければ null */
export async function linkSessionUrl(id: string, url: string | null): Promise<Session | null> {
  const [row] = await db.update(sessions).set(url ? { url, linkToken: null } : { url }).where(eq(sessions.id, id)).returning();
  return row ? toSession(row) : null;
}

export async function findSessionByUrl(url: string): Promise<Session | null> {
  const [row] = await db.select().from(sessions).where(eq(sessions.url, url));
  return row ? toSession(row) : null;
}

/** Claude の名前を変える。無ければ null */
export async function renameSession(id: string, title: string): Promise<Session | null> {
  const [row] = await db.update(sessions).set({ title, autoTitle: false }).where(eq(sessions.id, id)).returning();
  return row ? toSession(row) : null;
}

// ---------- 未配属（Claude Desktop で始めた Code のセッションの自動登録） ----------

/** 削除するセッションの ID を覚え、次のフックで自動登録し直さないようにする */
function dismiss(tx: Tx, rows: (typeof sessions.$inferSelect)[]): void {
  const ids = rows.flatMap((r) => [r.claudeCodeSessionId, r.claudeDesktopSessionId, r.url && idFromUrl(r.url)]).filter((v) => !!v) as string[];
  if (ids.length) tx.insert(dismissedSessions).values(ids.map((id) => ({ id }))).onConflictDoNothing().run();
}

/** 削除済みのセッションの ID（Claude Code・Claude Desktop・URL のどれか） */
export async function listDismissed(): Promise<string[]> {
  return (await db.select({ id: dismissedSessions.id }).from(dismissedSessions)).map((r) => r.id);
}

/** 部署の無いセッションとして登録する。同時に届いたフックで登録済みなら null */
export async function registerUnassignedSession(input: {
  title: string; color: string; status: SessionStatus; url: string | null;
  kind: NewSessionKind | null;
  /** この Mac の Code のセッションだけ（フックで状態が届く） */
  claudeCodeSessionId?: string; claudeDesktopSessionId?: string; claudeCodeCwd?: string | null;
}): Promise<Session | null> {
  const [row] = await db
    .insert(sessions)
    .values({ ...input, departmentId: null, autoTitle: true, lastHookAt: input.claudeCodeSessionId ? new Date() : null })
    .onConflictDoNothing()
    .returning();
  return row ? toSession(row) : null;
}

export async function findSessionByDesktopSessionId(claudeDesktopSessionId: string): Promise<Session | null> {
  const [row] = await db.select().from(sessions).where(eq(sessions.claudeDesktopSessionId, claudeDesktopSessionId));
  return row ? toSession(row) : null;
}

/** Desktop のセッションの中で Claude Code の ID が変わった（/clear など）ときに、新しい ID へ付け替える */
export async function replaceClaudeCodeSessionId(id: string, claudeCodeSessionId: string): Promise<void> {
  await db.update(sessions).set({ claudeCodeSessionId }).where(eq(sessions.id, id));
}

/** 自動の名前を Claude Desktop のタイトルに合わせる。変わらなかった（手で名前を変えていた）なら null */
export async function syncAutoTitle(id: string, title: string): Promise<Session | null> {
  const [row] = await db
    .update(sessions)
    .set({ title })
    .where(and(eq(sessions.id, id), eq(sessions.autoTitle, true), ne(sessions.title, title)))
    .returning();
  return row ? toSession(row) : null;
}

/** セッションを部署に入れる（別の部署にいれば移す）。departmentId が null なら、部署から外して未配属にする。無いなら null */
export async function assignDepartment(id: string, departmentId: string | null): Promise<Session | null> {
  const [row] = await db.update(sessions).set({ departmentId }).where(eq(sessions.id, id)).returning();
  return row ? toSession(row) : null;
}

/** フローの矢印でほかのセッションとつながっているか */
export async function hasFlowEdges(sessionId: string): Promise<boolean> {
  const rows = await db
    .select({ from: flowEdges.fromSessionId })
    .from(flowEdges)
    .where(or(eq(flowEdges.fromSessionId, sessionId), eq(flowEdges.toSessionId, sessionId)))
    .limit(1);
  return rows.length > 0;
}

/** 未配属のセッションの記録を外す（部署の Claude が代わりに連携するとき。削除済みとしては覚えない） */
export async function removeUnassignedSession(id: string): Promise<void> {
  await db.delete(sessions).where(and(eq(sessions.id, id), isNull(sessions.departmentId)));
}

export async function getSession(id: string): Promise<Session | null> {
  const [row] = await db.select().from(sessions).where(eq(sessions.id, id));
  return row ? toSession(row) : null;
}

/** Claude のセッション ID（フックの session_id）が URL に含まれるセッションを探す */
export async function findSessionByClaudeSessionId(claudeSessionId: string): Promise<Session | null> {
  if (!/^[0-9A-Za-z_-]{8,}$/.test(claudeSessionId)) return null;
  const [row] = await db.select().from(sessions).where(like(sessions.url, `%${claudeSessionId}%`));
  return row ? toSession(row) : null;
}

/** Claude Code のセッション ID（フックの session_id）で連携したセッションを探す */
export async function findSessionByClaudeCodeSessionId(claudeCodeSessionId: string): Promise<Session | null> {
  const [row] = await db.select().from(sessions).where(eq(sessions.claudeCodeSessionId, claudeCodeSessionId));
  return row ? toSession(row) : null;
}

/** フックで状態を更新し、受け取った時刻（= Claude Code と連携済みの印）を記録する */
export async function setSessionStatus(id: string, status: SessionStatus, claudeDesktopSessionId?: string): Promise<Session | null> {
  const set = { status, lastHookAt: new Date(), ...(claudeDesktopSessionId ? { claudeDesktopSessionId } : {}) };
  const [row] = await db.update(sessions).set(set).where(eq(sessions.id, id)).returning();
  return row ? toSession(row) : null;
}

/** セッションの記録を外す（Claude Desktop で消えたとき。削除済みとしては覚えない） */
export async function removeSession(id: string): Promise<boolean> {
  return (await db.delete(sessions).where(eq(sessions.id, id)).returning({ id: sessions.id })).length > 0;
}

export async function deleteSession(id: string): Promise<boolean> {
  return transact((tx) => {
    const rows = tx.delete(sessions).where(eq(sessions.id, id)).returning().all();
    dismiss(tx, rows);
    return rows.length > 0;
  });
}

export async function listScenarios(): Promise<Scenario[]> {
  return db.select().from(scenarios).orderBy(asc(scenarios.id));
}

const ledgerTables = { costs: productCosts, sales: productSales } as const;

const toLedgerRow = (r: { id: string; item: string; amount: number }): LedgerRow => ({ id: r.id, item: r.item, amount: r.amount });

/** SQLite のエラーコード（Drizzle が元のエラーを cause に包むこともある） */
const dbCode = (e: unknown) => (e as { code?: string })?.code ?? (e as { cause?: { code?: string } })?.cause?.code;
/** 同じ部署に同名のプロダクトがある（UNIQUE 違反） */
const isDuplicate = (e: unknown) => dbCode(e) === 'SQLITE_CONSTRAINT_UNIQUE';
/** 親（プロダクト・部署など）が無い（外部キー違反） */
const isMissingParent = (e: unknown) => dbCode(e) === 'SQLITE_CONSTRAINT_FOREIGNKEY';

/** プロダクトの子の行（費用・売上実績）を集める。追加順 */
async function ledgersOf(productIds: string[]): Promise<Record<LedgerKind, Map<string, LedgerRow[]>>> {
  const out = { costs: new Map<string, LedgerRow[]>(), sales: new Map<string, LedgerRow[]>() };
  if (!productIds.length) return out;
  for (const kind of ['costs', 'sales'] as const) {
    const t = ledgerTables[kind];
    const rows = await db.select().from(t).where(inArray(t.productId, productIds)).orderBy(asc(t.createdAt), asc(t.id));
    for (const r of rows) {
      const list = out[kind].get(r.productId) ?? [];
      list.push(toLedgerRow(r));
      out[kind].set(r.productId, list);
    }
  }
  return out;
}

type ProductRow = typeof products.$inferSelect;
const toProduct = (r: ProductRow, ledgers: Record<LedgerKind, Map<string, LedgerRow[]>>): Product => ({
  id: r.id,
  departmentId: r.departmentId,
  icon: r.icon,
  name: r.name,
  description: r.description,
  targetRevenue: r.targetRevenue,
  url: r.url,
  docPath: r.docPath,
  costs:ledgers.costs.get(r.id) ?? [],
  sales: ledgers.sales.get(r.id) ?? [],
});

/** プロダクト一覧（費用・売上実績つき。部署の並び → 部署内の並び順 → 名前） */
export async function listProducts(): Promise<Product[]> {
  const rows = await db
    .select({ p: products })
    .from(products)
    .innerJoin(departments, eq(products.departmentId, departments.id))
    .orderBy(asc(departments.gridCol), asc(departments.gridRow), asc(products.sortOrder), asc(products.name));
  const ledgers = await ledgersOf(rows.map((r) => r.p.id));
  return rows.map((r) => toProduct(r.p, ledgers));
}

async function getProduct(id: string): Promise<Product | null> {
  const [row] = await db.select().from(products).where(eq(products.id, id));
  return row ? toProduct(row, await ledgersOf([id])) : null;
}

/** プロダクトを作る（部署の中で最後に並ぶ）。部署が無ければ 'no-department'、同名があれば 'duplicate' */
export async function createProduct(departmentId: string, input: ProductInput): Promise<Product | 'no-department' | 'duplicate'> {
  if (!(await departmentExists(departmentId))) return 'no-department';
  const [{ last }] = await db.select({ last: max(products.sortOrder) }).from(products).where(eq(products.departmentId, departmentId));
  try {
    const [row] = await db.insert(products).values({ departmentId, ...input, sortOrder: (last ?? -1) + 1 }).returning();
    return toProduct(row, await ledgersOf([]));
  } catch (e) {
    if (isDuplicate(e)) return 'duplicate';
    throw e;
  }
}

/** プロダクトを編集（送った項目だけ）。無ければ null、同名があれば 'duplicate' */
export async function updateProduct(id: string, patch: Partial<ProductInput>): Promise<Product | null | 'duplicate'> {
  if (!Object.keys(patch).length) return getProduct(id);
  try {
    const [row] = await db.update(products).set(patch).where(eq(products.id, id)).returning({ id: products.id });
    return row ? getProduct(id) : null;
  } catch (e) {
    if (isDuplicate(e)) return 'duplicate';
    throw e;
  }
}

/** プロダクトを削除（費用・売上実績も消える：ON DELETE CASCADE）。無ければ false */
export async function deleteProduct(id: string): Promise<boolean> {
  const rows = await db.delete(products).where(eq(products.id, id)).returning({ id: products.id });
  return rows.length > 0;
}

/** 費用・売上実績の行を追加。プロダクトが無ければ null */
export async function addLedgerRow(kind: LedgerKind, productId: string, row: { item: string; amount: number }): Promise<LedgerRow | null> {
  try {
    const [r] = await db.insert(ledgerTables[kind]).values({ productId, ...row }).returning();
    return toLedgerRow(r);
  } catch (e) {
    // プロダクトが無い（先に消された）なら外部キー違反になる
    if (isMissingParent(e)) return null;
    throw e;
  }
}

/** 費用・売上実績の行を編集。行（そのプロダクトの）が無ければ null */
export async function updateLedgerRow(
  kind: LedgerKind, productId: string, rowId: string, row: { item?: string; amount?: number },
): Promise<LedgerRow | null> {
  const t = ledgerTables[kind];
  const where = and(eq(t.id, rowId), eq(t.productId, productId));
  const [r] = Object.keys(row).length
    ? await db.update(t).set(row).where(where).returning()
    : await db.select().from(t).where(where);
  return r ? toLedgerRow(r) : null;
}

/** 費用・売上実績の行を削除。無ければ false */
export async function deleteLedgerRow(kind: LedgerKind, productId: string, rowId: string): Promise<boolean> {
  const t = ledgerTables[kind];
  const rows = await db.delete(t).where(and(eq(t.id, rowId), eq(t.productId, productId))).returning({ id: t.id });
  return rows.length > 0;
}

// ---------- フロー ----------

/** 部署のフロー（その部署のセッションの工程と矢印） */
export async function getFlow(departmentId: string): Promise<DepartmentFlow> {
  const ids = (await db.select({ id: sessions.id }).from(sessions).where(eq(sessions.departmentId, departmentId))).map((r) => r.id);
  if (!ids.length) return { steps: [], edges: [] };
  const steps = await db.select().from(flowSteps).where(inArray(flowSteps.sessionId, ids));
  const edges = await db.select().from(flowEdges).where(inArray(flowEdges.fromSessionId, ids));
  return {
    steps: steps.map((s) => ({ sessionId: s.sessionId, skill: s.skill, args: s.args, webhookToken: s.webhookToken })),
    edges: edges.map((e) => ({ from: e.fromSessionId, to: e.toSessionId })),
  };
}

/** 部署のフローをまとめて置き換える（検証は呼び出し側）。同じセッションの工程は Webhook の URL を引き継ぐ */
export async function saveFlow(departmentId: string, flow: DepartmentFlow): Promise<DepartmentFlow> {
  const ids = (await db.select({ id: sessions.id }).from(sessions).where(eq(sessions.departmentId, departmentId))).map((r) => r.id);
  const tokens = new Map(
    ids.length
      ? (await db.select().from(flowSteps).where(inArray(flowSteps.sessionId, ids))).map((s) => [s.sessionId, s.webhookToken])
      : [],
  );
  transact((tx) => {
    if (ids.length) {
      tx.delete(flowEdges).where(inArray(flowEdges.fromSessionId, ids)).run();
      tx.delete(flowSteps).where(inArray(flowSteps.sessionId, ids)).run();
    }
    if (flow.steps.length) {
      tx.insert(flowSteps).values(
        flow.steps.map((s) => {
          const webhookToken = tokens.get(s.sessionId);
          return { sessionId: s.sessionId, skill: s.skill, args: s.args, ...(webhookToken ? { webhookToken } : {}) };
        }),
      ).run();
    }
    if (flow.edges.length) {
      tx.insert(flowEdges).values(flow.edges.map((e) => ({ fromSessionId: e.from, toSessionId: e.to }))).run();
    }
  });
  return getFlow(departmentId);
}

/** セッションの工程（無ければ null） */
export async function getFlowStep(sessionId: string): Promise<{ skill: string; args: string; webhookToken: string } | null> {
  const [row] = await db.select().from(flowSteps).where(eq(flowSteps.sessionId, sessionId));
  return row ? { skill: row.skill, args: row.args, webhookToken: row.webhookToken } : null;
}

/** Webhook のトークンから工程のセッション */
export async function findStepByWebhookToken(token: string): Promise<{ sessionId: string; skill: string } | null> {
  const [row] = await db.select().from(flowSteps).where(eq(flowSteps.webhookToken, token));
  return row ? { sessionId: row.sessionId, skill: row.skill } : null;
}

/** そのセッションの工程が実行中か */
export async function hasRunningFlow(sessionId: string): Promise<boolean> {
  const [row] = await db.select({ id: flowRuns.id }).from(flowRuns).where(and(eq(flowRuns.sessionId, sessionId), eq(flowRuns.status, 'running'))).limit(1);
  return !!row;
}

/** セッションから出る矢印の先 */
export async function flowSuccessors(sessionId: string): Promise<string[]> {
  const rows = await db.select({ to: flowEdges.toSessionId }).from(flowEdges).where(eq(flowEdges.fromSessionId, sessionId));
  return rows.map((r) => r.to);
}

const toFlowRun = (r: typeof flowRuns.$inferSelect): FlowRun => ({
  id: r.id,
  departmentId: r.departmentId,
  sessionId: r.sessionId,
  skill: r.skill,
  trigger: r.trigger,
  status: r.status,
  parentRunId: r.parentRunId,
  outputDir: r.outputDir,
  resultText: r.resultText,
  error: r.error,
  prompt: r.prompt,
  deniedCount: r.permissionDenials.length,
  startedAt: r.startedAt.toISOString(),
  finishedAt: r.finishedAt ? r.finishedAt.toISOString() : null,
});

export async function createFlowRun(input: {
  departmentId: string; sessionId: string; skill: string; trigger: FlowTrigger; parentRunId: string | null; outputDir: string;
}): Promise<FlowRun> {
  const [row] = await db.insert(flowRuns).values(input).returning();
  return toFlowRun(row);
}

export async function finishFlowRun(
  id: string,
  result: { ok: boolean; resultText: string | null; error: string | null; permissionDenials: unknown[] },
): Promise<FlowRun | null> {
  const [row] = await db
    .update(flowRuns)
    .set({
      status: result.ok ? 'succeeded' : 'failed',
      resultText: result.resultText,
      error: result.error,
      permissionDenials: result.permissionDenials,
      finishedAt: new Date(),
    })
    .where(eq(flowRuns.id, id))
    .returning();
  return row ? toFlowRun(row) : null;
}

/** 部署の直近の実行記録（新しい順） */
export async function listFlowRuns(departmentId: string, limit = 30): Promise<FlowRun[]> {
  const rows = await db
    .select()
    .from(flowRuns)
    .where(eq(flowRuns.departmentId, departmentId))
    .orderBy(desc(flowRuns.startedAt))
    .limit(limit);
  return rows.map(toFlowRun);
}

/** サーバーの起動時：前回の実行中のまま残った記録を失敗にする */
export async function failStaleFlowRuns(): Promise<void> {
  await db
    .update(flowRuns)
    .set({ status: 'failed', error: 'サーバーが再起動したため中断しました', finishedAt: new Date() })
    .where(eq(flowRuns.status, 'running'));
}

// ---------- タスク ----------

const toTaskFile = (f: typeof taskFiles.$inferSelect): TaskFile => ({ id: f.id, name: f.name, size: f.size, path: taskFilePath(f) });

/** タスクの行に、参照資料（足した順）を付ける */
async function toTasks(rows: (typeof tasks.$inferSelect)[]): Promise<Task[]> {
  if (!rows.length) return [];
  const files = await db.select().from(taskFiles).where(inArray(taskFiles.taskId, rows.map((t) => t.id))).orderBy(asc(taskFiles.createdAt), asc(taskFiles.id));
  const byTask = new Map<string, TaskFile[]>();
  for (const f of files) byTask.set(f.taskId, [...(byTask.get(f.taskId) ?? []), toTaskFile(f)]);
  return rows.map(({ createdAt: _createdAt, stepsAskedAt, stepsReady, ...t }) => ({ ...t, stepsState: stepsReady ? 'ready' : stepsAskedAt ? 'asked' : 'none', files: byTask.get(t.id) ?? [] }));
}
const toTask = async (row: typeof tasks.$inferSelect): Promise<Task> => (await toTasks([row]))[0];

/** タスク一覧（作った順） */
export async function listTasks(): Promise<Task[]> {
  return toTasks(await db.select().from(tasks).orderBy(asc(tasks.createdAt), asc(tasks.id)));
}

export async function getTask(id: string): Promise<Task | null> {
  const [row] = await db.select().from(tasks).where(eq(tasks.id, id));
  return row ? toTask(row) : null;
}

/** その Claude が受け持つタスク（作った順） */
export async function listSessionTasks(sessionId: string): Promise<Task[]> {
  return toTasks(await db.select().from(tasks).where(eq(tasks.sessionId, sessionId)).orderBy(asc(tasks.createdAt), asc(tasks.id)));
}

/** タスクを作る。担当の Claude が無ければ 'no-parent' */
export async function createTask(input: TaskInput): Promise<Task | 'no-parent'> {
  try {
    const [row] = await db.insert(tasks).values(input).returning();
    return await toTask(row);
  } catch (e) {
    if (isMissingParent(e)) return 'no-parent';
    throw e;
  }
}

/** タスクを編集（送った項目だけ）。無ければ null、担当の Claude が無ければ 'no-parent' */
export async function updateTask(id: string, patch: Partial<TaskInput>): Promise<Task | null | 'no-parent'> {
  try {
    const [row] = Object.keys(patch).length
      ? await db.update(tasks).set({ ...patch, ...(patch.status && patch.status !== 'todo' ? { stepsAskedAt: null, stepsReady: true } : {}) }).where(eq(tasks.id, id)).returning()
      : await db.select().from(tasks).where(eq(tasks.id, id));
    return row ? await toTask(row) : null;
  } catch (e) {
    if (isMissingParent(e)) return 'no-parent';
    throw e;
  }
}

/** 手順の具体化を頼んだ。タスクが無ければ null */
export async function markStepsAsked(id: string): Promise<Task | null> {
  const [row] = await db.update(tasks).set({ stepsAskedAt: new Date(), stepsReady: false }).where(eq(tasks.id, id)).returning();
  return row ? await toTask(row) : null;
}

/** 手順ができるのを待っている、チャット・Cowork のタスク */
export async function listTasksAwaitingSteps(): Promise<{ id: string; url: string; askedAt: Date }[]> {
  const rows = await db
    .select({ id: tasks.id, url: sessions.url, askedAt: tasks.stepsAskedAt })
    .from(tasks)
    .innerJoin(sessions, eq(tasks.sessionId, sessions.id))
    .where(and(eq(tasks.status, 'todo'), isNotNull(tasks.stepsAskedAt), isNotNull(sessions.url), isNull(sessions.claudeCodeSessionId)));
  return rows.flatMap(({ id, url, askedAt }) => (url && askedAt ? [{ id, url, askedAt }] : []));
}

/** できた手順を保存し、作業を始められるようにする。待っているあいだに利用者が進めていたら、何もせず null */
export async function finishSteps(id: string, steps: string): Promise<Task | null> {
  const [row] = await db
    .update(tasks)
    .set({ steps, stepsAskedAt: null, stepsReady: true })
    .where(and(eq(tasks.id, id), eq(tasks.status, 'todo'), isNotNull(tasks.stepsAskedAt)))
    .returning();
  return row ? await toTask(row) : null;
}

/** タスクを削除し、消したタスクを返す。無ければ null */
export async function deleteTask(id: string): Promise<Task | null> {
  const [row] = await db.delete(tasks).where(eq(tasks.id, id)).returning();
  return row ? toTask(row) : null;
}

/** 参照資料を足す。タスクが無ければ 'no-parent'、上限なら 'full'（数えてから足すまでに、ほかの追加は割り込まない） */
export async function addTaskFile(input: { id: string; taskId: string; name: string; size: number }): Promise<TaskFile | 'no-parent' | 'full'> {
  return transact<TaskFile | 'no-parent' | 'full'>((tx) => {
    const task = tx.select({ id: tasks.id }).from(tasks).where(eq(tasks.id, input.taskId)).get();
    if (!task) return 'no-parent';
    const n = tx.select({ n: count() }).from(taskFiles).where(eq(taskFiles.taskId, input.taskId)).get()?.n ?? 0;
    if (n >= TASK_FILES_MAX) return 'full';
    const row = tx.insert(taskFiles).values(input).returning().get();
    return toTaskFile(row);
  });
}

const taskFileIs = (taskId: string, id: string) => and(eq(taskFiles.taskId, taskId), eq(taskFiles.id, id));

export async function getTaskFile(taskId: string, id: string): Promise<TaskFile | null> {
  const [row] = await db.select().from(taskFiles).where(taskFileIs(taskId, id));
  return row ? toTaskFile(row) : null;
}

/** 参照資料の記録を消し、消したものを返す。無ければ null */
export async function deleteTaskFile(taskId: string, id: string): Promise<TaskFile | null> {
  const [row] = await db.delete(taskFiles).where(taskFileIs(taskId, id)).returning();
  return row ? toTaskFile(row) : null;
}

// ---------- 外部のチケット（Jira）との紐付け ----------

const toTicketConnection = ({ createdAt: _createdAt, updatedAt: _updatedAt, ...c }: typeof ticketConnections.$inferSelect): TicketConnection => c;

/** 接続設定の一覧（足した順） */
export async function listTicketConnections(): Promise<TicketConnection[]> {
  return (await db.select().from(ticketConnections).orderBy(asc(ticketConnections.createdAt), asc(ticketConnections.id))).map(toTicketConnection);
}

/** 接続設定を足す（id が無いとき）か、置き換える */
export async function saveTicketConnection(c: Omit<TicketConnection, 'id'>, id?: string): Promise<TicketConnection | null> {
  const [row] = id
    ? await db.update(ticketConnections).set({ ...c, updatedAt: new Date() }).where(eq(ticketConnections.id, id)).returning()
    : await db.insert(ticketConnections).values(c).returning();
  return row ? toTicketConnection(row) : null;
}

export async function deleteTicketConnection(id: string): Promise<void> {
  await db.delete(ticketConnections).where(eq(ticketConnections.id, id));
}

const toTicketLink = ({ createdAt: _createdAt, ...l }: typeof ticketLinks.$inferSelect): TicketLink => l;

/** 紐付けの一覧（作った順） */
export async function listTicketLinks(): Promise<TicketLink[]> {
  return (await db.select().from(ticketLinks).orderBy(asc(ticketLinks.createdAt), asc(ticketLinks.id))).map(toTicketLink);
}

export async function getTicketLink(id: string): Promise<TicketLink | null> {
  const [row] = await db.select().from(ticketLinks).where(eq(ticketLinks.id, id));
  return row ? toTicketLink(row) : null;
}

/**
 * まだ紐付けの無いチケットの分を足す。あるものは、変わることのあるキーだけを合わせる。
 * sameSite（同じサイトのほかの接続設定）に紐付けがあれば、スペースを移ったチケットなので、担当の Claude ごと引き継ぐ
 */
export async function addTicketLinks(connectionId: string, issues: { id: string; key: string }[], sameSite: string[]): Promise<void> {
  if (!issues.length) return;
  transact((tx) => {
    if (sameSite.length) {
      tx
        .update(ticketLinks)
        .set({ connectionId })
        .where(and(inArray(ticketLinks.connectionId, sameSite), inArray(ticketLinks.issueId, issues.map((i) => i.id))))
        .run();
    }
    tx
      .insert(ticketLinks)
      .values(issues.map((i) => ({ connectionId, issueId: i.id, issueKey: i.key })))
      .onConflictDoUpdate({ target: [ticketLinks.connectionId, ticketLinks.issueId], set: { issueKey: sql`excluded.issue_key` } })
      .run();
  });
}

export async function updateTicketLink(id: string, patch: Partial<Pick<TicketLink, 'kind' | 'sessionId'>>): Promise<TicketLink | null> {
  const [row] = await db.update(ticketLinks).set(patch).where(eq(ticketLinks.id, id)).returning();
  return row ? toTicketLink(row) : null;
}

/** その Claude が、タスクかチケットを受け持っているか */
export async function hasWork(sessionId: string): Promise<boolean> {
  return hasWorkIn(db, sessionId);
}

function hasWorkIn(q: Pick<Tx, 'select'>, sessionId: string): boolean {
  return !!q.select({ id: tasks.id }).from(tasks).where(eq(tasks.sessionId, sessionId)).limit(1).get()
    || !!q.select({ id: ticketLinks.id }).from(ticketLinks).where(eq(ticketLinks.sessionId, sessionId)).limit(1).get();
}

/** 紐付けを消す。担当の Claude が未配属で、ほかに受け持ちが無ければ一緒に外し（自動では足し直さない）、その ID を返す */
export async function closeTicketLink(id: string): Promise<string | null> {
  return transact<string | null>((tx) => {
    const [link] = tx.delete(ticketLinks).where(eq(ticketLinks.id, id)).returning().all();
    if (!link?.sessionId || hasWorkIn(tx, link.sessionId)) return null;
    const rows = tx.delete(sessions).where(and(eq(sessions.id, link.sessionId), isNull(sessions.departmentId))).returning().all();
    dismiss(tx, rows);
    return rows[0]?.id ?? null;
  });
}

/**
 * タスクをチケットに置き換える：種別と担当を引き継いだ紐付けを作り、タスクを消す。
 * sentFiles は Jira に添付した参照資料の ID。添付しているあいだに資料が足されていたら、何も変えずに 'files-changed'
 */
export async function replaceTaskWithLink(taskId: string, connectionId: string, issue: { id: string; key: string }, sentFiles: string[]): Promise<TicketLink | 'files-changed'> {
  return transact<TicketLink | 'files-changed'>((tx) => {
    const files = tx.select({ id: taskFiles.id }).from(taskFiles).where(eq(taskFiles.taskId, taskId)).all();
    if (files.some((f) => !sentFiles.includes(f.id))) return 'files-changed';
    const [task] = tx.delete(tasks).where(eq(tasks.id, taskId)).returning().all();
    const from = task ? { kind: task.kind, sessionId: task.sessionId } : {};
    const row = tx
      .insert(ticketLinks)
      .values({ connectionId, issueId: issue.id, issueKey: issue.key, ...from })
      .onConflictDoUpdate({ target: [ticketLinks.connectionId, ticketLinks.issueId], set: { issueKey: issue.key, ...from } })
      .returning()
      .get();
    return toTicketLink(row);
  });
}
