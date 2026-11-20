import { asc, count, eq, ilike } from 'drizzle-orm';
import type { Department, Product, Scenario, Session, SessionStatus } from '../src/domain/types';
import { db } from './db/client';
import { departments, products, scenarios, sessions } from './db/schema';

/** DB の行 ⇄ ドメイン型の変換をここに閉じ込める */

const toDepartment = (d: typeof departments.$inferSelect): Department => ({
  id: d.id, name: d.name, color: d.color, col: d.gridCol, row: d.gridRow, scenarioId: d.scenarioId, claudeProjectUrl: d.claudeProjectUrl,
});

export async function listDepartments(): Promise<Department[]> {
  const rows = await db.select().from(departments).orderBy(asc(departments.gridRow), asc(departments.gridCol));
  return rows.map(toDepartment);
}

export async function getDepartment(id: string): Promise<Department | null> {
  const [row] = await db.select().from(departments).where(eq(departments.id, id));
  return row ? toDepartment(row) : null;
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
  const rows = await db.delete(departments).where(eq(departments.id, id)).returning({ id: departments.id });
  return rows.length > 0;
}

/** 部署名を変更。部署が無ければ null */
export async function renameDepartment(id: string, name: string): Promise<Department | null> {
  const [row] = await db.update(departments).set({ name }).where(eq(departments.id, id)).returning();
  return row ? toDepartment(row) : null;
}

const toSession = (r: typeof sessions.$inferSelect): Session => ({
  id: r.id, title: r.title, color: r.color, departmentId: r.departmentId, status: r.status, ...(r.url ? { url: r.url } : {}),
  claudeCodeConnected: r.lastHookAt !== null,
});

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
  id?: string; title: string; color: string; departmentId: string; status?: SessionStatus; url?: string;
}): Promise<Session> {
  const [row] = await db
    .insert(sessions)
    .values({ id: input.id, title: input.title, color: input.color, departmentId: input.departmentId, status: input.status, url: input.url })
    .returning();
  return toSession(row);
}

/** セッションに Claude（chat/cowork）のセッション URL を紐づける（null で解除）。無ければ null */
export async function linkSessionUrl(id: string, url: string | null): Promise<Session | null> {
  const [row] = await db.update(sessions).set({ url }).where(eq(sessions.id, id)).returning();
  return row ? toSession(row) : null;
}

export async function findSessionByUrl(url: string): Promise<Session | null> {
  const [row] = await db.select().from(sessions).where(eq(sessions.url, url));
  return row ? toSession(row) : null;
}

/** Claude の名前を変える。無ければ null */
export async function renameSession(id: string, title: string): Promise<Session | null> {
  const [row] = await db.update(sessions).set({ title }).where(eq(sessions.id, id)).returning();
  return row ? toSession(row) : null;
}

export async function getSession(id: string): Promise<Session | null> {
  const [row] = await db.select().from(sessions).where(eq(sessions.id, id));
  return row ? toSession(row) : null;
}

/** Claude のセッション ID（フックの session_id）が URL に含まれるセッションを探す */
export async function findSessionByClaudeSessionId(claudeSessionId: string): Promise<Session | null> {
  if (!/^[0-9A-Za-z_-]{8,}$/.test(claudeSessionId)) return null;
  const [row] = await db.select().from(sessions).where(ilike(sessions.url, `%${claudeSessionId}%`));
  return row ? toSession(row) : null;
}

/** フックで状態を更新し、受け取った時刻（= Claude Code と連携済みの印）を記録する */
export async function setSessionStatus(id: string, status: SessionStatus): Promise<Session | null> {
  const [row] = await db.update(sessions).set({ status, lastHookAt: new Date() }).where(eq(sessions.id, id)).returning();
  return row ? toSession(row) : null;
}

export async function deleteSession(id: string): Promise<boolean> {
  const rows = await db.delete(sessions).where(eq(sessions.id, id)).returning({ id: sessions.id });
  return rows.length > 0;
}

export async function listScenarios(): Promise<Scenario[]> {
  return db.select().from(scenarios).orderBy(asc(scenarios.id));
}

/** プロダクト一覧（部署 ID 付き。部署の並び → 部署内の並び順） */
export async function listProducts(): Promise<Product[]> {
  return db
    .select({
      id: products.id,
      departmentId: products.departmentId,
      icon: products.icon,
      name: products.name,
      description: products.description,
    })
    .from(products)
    .innerJoin(departments, eq(products.departmentId, departments.id))
    .orderBy(asc(departments.gridRow), asc(departments.gridCol), asc(products.sortOrder), asc(products.name));
}
