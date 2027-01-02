import { sql } from 'drizzle-orm';
import { check, foreignKey, index, integer, sqliteTable, text, unique } from 'drizzle-orm/sqlite-core';
import type { NewSessionKind, ScenarioStep, SessionStatus, TaskKind, TaskStatus } from '@/domain/types';
import type { StatusMap } from '@/domain/ticket';
import { CLAUDE_NAME_MAX, DEPARTMENT_NAME_MAX, LEDGER_ITEM_MAX, PRODUCT_DESCRIPTION_MAX, PRODUCT_NAME_MAX, SHELF_TITLE_MAX, SHELF_URL_MAX } from '@/domain/rules';
import { TASK_KINDS, TASK_MEETING_MAX, TASK_MINUTES_MAX, TASK_STATUSES, TASK_STEPS_MAX, TASK_TITLE_MAX, TASK_URL_MAX } from '@/domain/taskPlan';

/*
 * DB スキーマ（Drizzle・SQLite）。ここを編集したら `npm run db:generate` でマイグレーションを作り、
 * `npm run db:migrate` で適用する。
 */

/** 日時（1970年からのミリ秒で持つ） */
const timestamp = (name: string) => integer(name, { mode: 'timestamp_ms' });
/** 真偽値（0 / 1 で持つ） */
const boolean = (name: string) => integer(name, { mode: 'boolean' });

/** 部署 = 画面上の1部屋。Claude（chat/cowork）のプロジェクト1つと紐づく */
export const departments = sqliteTable(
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
    createdAt: timestamp('created_at').notNull().$defaultFn(() => new Date()),
  },
  (t) => [
    unique('departments_grid_col_grid_row_key').on(t.gridCol, t.gridRow),
    unique('departments_claude_project_url_key').on(t.claudeProjectUrl),
    check('departments_name_check', sql`length(${t.name}) BETWEEN 1 AND ${sql.raw(String(DEPARTMENT_NAME_MAX))}`),
    check('departments_grid_col_check', sql`${t.gridCol} >= 0`),
    check('departments_grid_row_check', sql`${t.gridRow} >= 0`),
  ],
);

/** セッション = 部署の席に座る Claude 1体。部署の子（多対1） */
export const sessions = sqliteTable(
  'sessions',
  {
    id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    /** Claude の名前（画面の名札に出す） */
    title: text('title').notNull(),
    /** Claude の体の色（作成時にランダムで決める） */
    color: text('color').notNull(),
    /** 部署。null は未配属（Claude Desktop で始めた Code のセッションを自動で足したもの。フロアの広場を歩く） */
    departmentId: text('department_id'),
    /** 名前を Claude Desktop のタイトルに合わせ続ける（自動で足したもの。手で名前を変えたら false） */
    autoTitle: boolean('auto_title').notNull().default(false),
    /** セッションの状態（Claude Code のフックで更新）。idle=待機中 / processing=処理中 / awaiting_approval=承認待ち / awaiting_input=回答待ち */
    status: text('status').$type<SessionStatus>().notNull().default('idle'),
    /** 紐づく Claude（chat/cowork）のセッションの URL（https://claude.ai/…）。未紐づけなら null */
    url: text('url'),
    /** Claude Code のフックのイベントを最後に受け取った時刻。null なら Claude Code と未連携 */
    lastHookAt: timestamp('last_hook_at'),
    /** Claude Desktop 側の Code セッション ID（local_…）。Desktop のセッションを直接開くのに使う */
    claudeDesktopSessionId: text('claude_desktop_session_id'),
    /** 連携した Claude Code のセッション ID（フックの session_id）。このセッション宛てのフックで状態が変わる */
    claudeCodeSessionId: text('claude_code_session_id'),
    /** 作成時に選んだ種類（code / chat / cowork）。紐づく前の見た目に使う。古いセッションは null */
    kind: text('kind').$type<NewSessionKind>(),
    /** 紐づけ待ちの目印（最初のメッセージの [claude-office:<token>]）。紐づいたら null */
    linkToken: text('link_token'),
    /** Claude Code のセッションの作業フォルダ（フックの cwd） */
    claudeCodeCwd: text('claude_code_cwd'),
    /** 一覧での並び（部署ごとに、小さい順）。並び替えていなければ null で、並び替えたもののあとに席の順で続く */
    sortOrder: integer('sort_order'),
    createdAt: timestamp('created_at').notNull().$defaultFn(() => new Date()),
  },
  (t) => [
    foreignKey({ name: 'sessions_department_id_fkey', columns: [t.departmentId], foreignColumns: [departments.id] })
      .onDelete('cascade'),
    index('sessions_department_id_idx').on(t.departmentId),
    unique('sessions_url_key').on(t.url),
    unique('sessions_claude_code_session_id_key').on(t.claudeCodeSessionId),
    unique('sessions_link_token_key').on(t.linkToken),
    check('sessions_kind_check', sql`${t.kind} IS NULL OR ${t.kind} IN ('code', 'chat', 'cowork')`),
    check('sessions_title_check', sql`length(${t.title}) BETWEEN 1 AND ${sql.raw(String(CLAUDE_NAME_MAX))}`),
    check('sessions_status_check', sql`${t.status} IN ('idle', 'processing', 'awaiting_approval', 'awaiting_input')`),
  ],
);

/** 削除したセッションの Claude Code / Claude Desktop 側の ID。自動で足し直さないために覚えておく */
export const dismissedSessions = sqliteTable('dismissed_sessions', {
  id: text('id').primaryKey(),
  createdAt: timestamp('created_at').notNull().$defaultFn(() => new Date()),
});

export const scenarios = sqliteTable('scenarios', {
  id: text('id').primaryKey(),
  request: text('request').notNull(),
  steps: text('steps', { mode: 'json' }).$type<ScenarioStep[]>().notNull(),
});

/** プロダクト = 部署の子（部署1つに複数）。部署を削除すると一緒に消える。費用・売上実績を子に持つ */
export const products = sqliteTable(
  'products',
  {
    id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    departmentId: text('department_id').notNull(),
    name: text('name').notNull(),
    icon: text('icon').notNull().default('📦'),
    /** 詳細（長文）。空でもよい */
    description: text('description').notNull().default(''),
    /** 目標売上（円） */
    targetRevenue: integer('target_revenue').notNull().default(0),
    /** プロダクトの URL（http(s)）。無ければ null */
    url: text('url'),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: timestamp('created_at').notNull().$defaultFn(() => new Date()),
  },
  (t) => [
    foreignKey({ name: 'products_department_id_fkey', columns: [t.departmentId], foreignColumns: [departments.id] })
      .onDelete('cascade'),
    index('products_department_id_idx').on(t.departmentId),
    unique('products_department_id_name_key').on(t.departmentId, t.name),
    check('products_name_check', sql`length(${t.name}) BETWEEN 1 AND ${sql.raw(String(PRODUCT_NAME_MAX))}`),
    check('products_description_check', sql`length(${t.description}) <= ${sql.raw(String(PRODUCT_DESCRIPTION_MAX))}`),
    check('products_target_revenue_check', sql`${t.targetRevenue} >= 0`),
  ],
);

/** 部署の本棚に置く資料（URL）。部署の子（部署1つに複数） */
export const shelfItems = sqliteTable(
  'shelf_items',
  {
    id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    departmentId: text('department_id').notNull(),
    title: text('title').notNull(),
    url: text('url').notNull(),
    createdAt: timestamp('created_at').notNull().$defaultFn(() => new Date()),
  },
  (t) => [
    foreignKey({ name: 'shelf_items_department_id_fkey', columns: [t.departmentId], foreignColumns: [departments.id] }).onDelete('cascade'),
    index('shelf_items_department_id_idx').on(t.departmentId),
    check('shelf_items_title_check', sql`length(${t.title}) BETWEEN 1 AND ${sql.raw(String(SHELF_TITLE_MAX))}`),
    check('shelf_items_url_check', sql`length(${t.url}) BETWEEN 1 AND ${sql.raw(String(SHELF_URL_MAX))}`),
  ],
);

/** プロダクトの費用・売上実績の1行（同じ形の子テーブル2つ） */
const ledgerTable = (name: 'product_costs' | 'product_sales') =>
  sqliteTable(
    name,
    {
      id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
      productId: text('product_id').notNull(),
      /** 費用項目 / 売上項目 */
      item: text('item').notNull(),
      /** 金額（円） */
      amount: integer('amount').notNull(),
      createdAt: timestamp('created_at').notNull().$defaultFn(() => new Date()),
    },
    (t) => [
      foreignKey({ name: `${name}_product_id_fkey`, columns: [t.productId], foreignColumns: [products.id] }).onDelete('cascade'),
      index(`${name}_product_id_idx`).on(t.productId),
      check(`${name}_item_check`, sql`length(${t.item}) BETWEEN 1 AND ${sql.raw(String(LEDGER_ITEM_MAX))}`),
      check(`${name}_amount_check`, sql`${t.amount} >= 0`),
    ],
  );

/** 費用（プロダクトの子、1対多） */
export const productCosts = ledgerTable('product_costs');
/** 売上実績（プロダクトの子、1対多） */
export const productSales = ledgerTable('product_sales');

/** タスク（一覧の「タスク」のタイムラインに並ぶ）。担当の Claude が消えても、タスクは残す */
export const tasks = sqliteTable(
  'tasks',
  {
    id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    title: text('title').notNull(),
    /** 種別：research=調査（チャット）/ work=作業（Cowork）/ build=実装（Code） */
    kind: text('kind').$type<TaskKind>().notNull().default('build'),
    status: text('status').$type<TaskStatus>().notNull().default('todo'),
    /** 期間（両端の日を含む）。日程なしなら両方 null */
    startDate: text('start_date'),
    endDate: text('end_date'),
    refUrl: text('ref_url').notNull().default(''),
    /** 発生した会議 */
    meeting: text('meeting').notNull().default(''),
    /** 目安時間（分） */
    minutes: integer('minutes'),
    steps: text('steps').notNull().default(''),
    /** 担当の Claude */
    sessionId: text('session_id'),
    /** 手順の具体化を頼んだ時刻。これよりあとの返答から手順を受け取る。できたか、TODO を出たら null */
    stepsAskedAt: timestamp('steps_asked_at'),
    /** 手順ができている（ボタンが「作業開始」になる） */
    stepsReady: boolean('steps_ready').notNull().default(false),
    createdAt: timestamp('created_at').notNull().$defaultFn(() => new Date()),
  },
  (t) => [
    foreignKey({ name: 'tasks_session_id_fkey', columns: [t.sessionId], foreignColumns: [sessions.id] }).onDelete('set null'),
    index('tasks_session_id_idx').on(t.sessionId),
    check('tasks_title_check', sql`length(${t.title}) BETWEEN 1 AND ${sql.raw(String(TASK_TITLE_MAX))}`),
    check('tasks_steps_check', sql`length(${t.steps}) <= ${sql.raw(String(TASK_STEPS_MAX))}`),
    check('tasks_meeting_check', sql`length(${t.meeting}) <= ${sql.raw(String(TASK_MEETING_MAX))}`),
    check('tasks_ref_url_check', sql`length(${t.refUrl}) <= ${sql.raw(String(TASK_URL_MAX))}`),
    check('tasks_minutes_check', sql`${t.minutes} BETWEEN 1 AND ${sql.raw(String(TASK_MINUTES_MAX))}`),
    check('tasks_kind_check', sql`${t.kind} IN (${sql.raw(TASK_KINDS.map((k) => `'${k}'`).join(', '))})`),
    check('tasks_status_check', sql`${t.status} IN (${sql.raw(TASK_STATUSES.map((s) => `'${s}'`).join(', '))})`),
    check('tasks_dates_check', sql`(${t.startDate} IS NULL) = (${t.endDate} IS NULL) AND (${t.startDate} IS NULL OR ${t.startDate} <= ${t.endDate})`),
  ],
);

/** タスクの参照資料。中身は Mac の中のファイル（server/lib/taskFiles.ts）で、ここには名前と大きさだけを置く */
export const taskFiles = sqliteTable(
  'task_files',
  {
    id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    taskId: text('task_id').notNull(),
    /** 選んだときのファイル名 */
    name: text('name').notNull(),
    /** 大きさ（バイト） */
    size: integer('size').notNull(),
    createdAt: timestamp('created_at').notNull().$defaultFn(() => new Date()),
  },
  (t) => [
    foreignKey({ name: 'task_files_task_id_fkey', columns: [t.taskId], foreignColumns: [tasks.id] }).onDelete('cascade'),
    index('task_files_task_id_idx').on(t.taskId),
  ],
);

/** 外部のチケット（Jira）の接続設定。1スペースに1行。API トークンは入れない（Keychain） */
export const ticketConnections = sqliteTable(
  'ticket_connections',
  {
    id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    /** サイトの URL（https://<サイト>.atlassian.net） */
    siteUrl: text('site_url').notNull(),
    cloudId: text('cloud_id').notNull(),
    /** スペース（旧プロジェクト）の ID とキー */
    spaceId: text('space_id').notNull(),
    spaceKey: text('space_key').notNull(),
    /** ログインに使うアカウント（メールアドレス）と、その識別子 */
    accountEmail: text('account_email').notNull(),
    accountId: text('account_id').notNull(),
    /** タスクを移すときに作るチケットの種類 */
    issueTypeId: text('issue_type_id').notNull(),
    /** 開始日の項目（サイトごとに違う）。使わなければ null */
    startDateFieldId: text('start_date_field_id'),
    /** Jira のステータスの ID → 持ち場。自動の対応から変えたものだけ */
    statusMap: text('status_map', { mode: 'json' }).$type<StatusMap>().notNull().default({}),
    createdAt: timestamp('created_at').notNull().$defaultFn(() => new Date()),
    updatedAt: timestamp('updated_at').notNull().$defaultFn(() => new Date()),
  },
  // 画面ではチケットをキー（ABC-1）で見分けるので、サイトが違っても同じキーのスペースは入れない
  (t) => [unique('ticket_connections_space_key_key').on(t.spaceKey)],
);

/** 外部のチケットと、このアプリの紐付け。チケットの中身（件名・期限・ステータスなど）は持たない */
export const ticketLinks = sqliteTable(
  'ticket_links',
  {
    id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    /** どのスペースのチケットか */
    connectionId: text('connection_id').notNull(),
    issueId: text('issue_id').notNull(),
    issueKey: text('issue_key').notNull(),
    /** 種別。発行するセッションの種類が決まる（tasks と同じ） */
    kind: text('kind').$type<TaskKind>().notNull().default('build'),
    /** 担当の Claude */
    sessionId: text('session_id'),
    createdAt: timestamp('created_at').notNull().$defaultFn(() => new Date()),
  },
  (t) => [
    // チケットの ID は、サイトが違うと重なることがある
    unique('ticket_links_connection_id_issue_id_key').on(t.connectionId, t.issueId),
    foreignKey({ name: 'ticket_links_connection_id_fkey', columns: [t.connectionId], foreignColumns: [ticketConnections.id] }).onDelete('cascade'),
    foreignKey({ name: 'ticket_links_session_id_fkey', columns: [t.sessionId], foreignColumns: [sessions.id] }).onDelete('set null'),
    index('ticket_links_session_id_idx').on(t.sessionId),
    check('ticket_links_kind_check', sql`${t.kind} IN (${sql.raw(TASK_KINDS.map((k) => `'${k}'`).join(', '))})`),
  ],
);
