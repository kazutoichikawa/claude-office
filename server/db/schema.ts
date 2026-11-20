import { sql } from 'drizzle-orm';
import { check, foreignKey, index, integer, jsonb, pgTable, text, timestamp, unique } from 'drizzle-orm/pg-core';
import type { ScenarioStep, SessionStatus } from '../../src/domain/types';
import { CLAUDE_NAME_MAX, DEPARTMENT_NAME_MAX } from '../../src/domain/rules';

/*
 * DB スキーマ（Drizzle）。ここを編集したら `npm run db:generate` でマイグレーションを作り、
 * `npm run db:migrate` で適用する。
 * 制約名は旧 schema.sql で作られた名前（Postgres の自動命名）に合わせてある。
 */

/** 部署 = 画面上の1部屋。Claude（chat/cowork）のプロジェクト1つと紐づく */
export const departments = pgTable(
  'departments',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    color: text('color').notNull(),
    gridCol: integer('grid_col').notNull(),
    gridRow: integer('grid_row').notNull(),
    scenarioId: text('scenario_id').notNull(),
    /** 紐づく Claude（chat/cowork）のプロジェクトの URL（https://claude.ai/…）。未紐づけなら null */
    claudeProjectUrl: text('claude_project_url'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('departments_grid_col_grid_row_key').on(t.gridCol, t.gridRow),
    unique('departments_claude_project_url_key').on(t.claudeProjectUrl),
    check('departments_name_check', sql`char_length(${t.name}) BETWEEN 1 AND ${sql.raw(String(DEPARTMENT_NAME_MAX))}`),
    check('departments_grid_col_check', sql`${t.gridCol} >= 0`),
    check('departments_grid_row_check', sql`${t.gridRow} >= 0`),
  ],
);

/** セッション = 部署の席に座る Claude 1体。部署の子（多対1） */
export const sessions = pgTable(
  'sessions',
  {
    id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    /** Claude の名前（画面の名札に出す） */
    title: text('title').notNull(),
    /** Claude の体の色（作成時にランダムで決める） */
    color: text('color').notNull(),
    departmentId: text('department_id').notNull(),
    /** セッションの状態（Claude Code のフックで更新）。idle=待機中 / processing=処理中 / awaiting_approval=承認待ち / awaiting_input=回答待ち */
    status: text('status').$type<SessionStatus>().notNull().default('idle'),
    /** 紐づく Claude（chat/cowork）のセッションの URL（https://claude.ai/…）。未紐づけなら null */
    url: text('url'),
    /** Claude Code のフックのイベントを最後に受け取った時刻。null なら Claude Code と未連携 */
    lastHookAt: timestamp('last_hook_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({ name: 'sessions_department_id_fkey', columns: [t.departmentId], foreignColumns: [departments.id] })
      .onDelete('cascade'),
    index('sessions_department_id_idx').on(t.departmentId),
    unique('sessions_url_key').on(t.url),
    check('sessions_title_check', sql`char_length(${t.title}) BETWEEN 1 AND ${sql.raw(String(CLAUDE_NAME_MAX))}`),
    check('sessions_status_check', sql`${t.status} IN ('idle', 'processing', 'awaiting_approval', 'awaiting_input')`),
  ],
);

export const scenarios = pgTable('scenarios', {
  id: text('id').primaryKey(),
  request: text('request').notNull(),
  steps: jsonb('steps').$type<ScenarioStep[]>().notNull(),
});

/** プロダクト = 部署の子（部署1つに複数）。部署を削除すると一緒に消える */
export const products = pgTable(
  'products',
  {
    id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    departmentId: text('department_id').notNull(),
    name: text('name').notNull(),
    icon: text('icon').notNull(),
    description: text('description').notNull(),
    sortOrder: integer('sort_order').notNull().default(0),
  },
  (t) => [
    foreignKey({ name: 'products_department_id_fkey', columns: [t.departmentId], foreignColumns: [departments.id] })
      .onDelete('cascade'),
    index('products_department_id_idx').on(t.departmentId),
    unique('products_department_id_name_key').on(t.departmentId, t.name),
  ],
);
