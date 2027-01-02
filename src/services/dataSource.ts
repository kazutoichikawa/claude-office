import type { StartKind } from '@/domain/types';
import type { TaskJob, TaskLink, TaskStart } from '@/domain/taskWork';
import type { TicketConnection, TicketConnectionInput, TicketList, TicketMapping, TicketMove, TicketParentOption, TicketPatch, TicketPlace, TicketProbe, TicketSubtask, TicketTypes, TokenSource } from '@/domain/ticket';
import type { Department, LedgerKind, LedgerRow, Product, ProductInput, Scenario, Session, ShelfItem, ShelfItemInput, Task, TaskFile, TaskInput } from '@/domain/types';
import { parseClaudeUrl, randomClaudeColor } from '@/domain/rules';
import { SCENARIOS } from '@/domain/scenarios';
import { DEPARTMENTS, SESSIONS } from '@/domain/seedData';

/**
 * アプリが表示するデータの取得口。
 * 通常は HttpDataSource（API サーバー → SQLite）、API が落ちていれば MockDataSource。
 */
export interface CompanyDataSource {
  getDepartments(): Promise<Department[]>;
  getSessions(): Promise<Session[]>;
  getScenarios(): Promise<Scenario[]>;
  getProducts(): Promise<Product[]>;
  /** 全部署の本棚の資料 */
  getShelfItems(): Promise<ShelfItem[]>;
  /** 部署を作る（位置・色・台本はサーバーが決める） */
  createDepartment(name: string): Promise<Department>;
  /** 部署を並び替える（今ある部署の ID をすべて、新しい順に）。並び替え後の部署一覧を返す */
  reorderDepartments(ids: string[]): Promise<Department[]>;
  /** 一覧のセッションを並び替える（同じ部署のセッションの ID を、新しい順に） */
  reorderSessions(ids: string[]): Promise<Session[]>;
  /** 部署を削除する（その部署のセッションも消える） */
  deleteDepartment(departmentId: string): Promise<void>;
  /** 部署名を変更して、変更後の部署を返す */
  renameDepartment(id: string, name: string): Promise<Department>;
  /** 部署にセッション（Claude）を1つ追加して返す。title は Claude の名前、色はサーバーがランダムに決める */
  /** departmentId が null なら、部署に属さない（未配属） */
  createSession(departmentId: string | null, title: string, kind?: StartKind): Promise<CreatedSession>;
  /** Claude の名前を変える */
  renameSession(sessionId: string, title: string): Promise<Session>;
  /** 部署に Claude プロジェクトを紐づける（https://claude.ai/… の URL）。紐づけ後の部署を返す */
  linkClaudeProject(departmentId: string, url: string): Promise<Department>;
  /** Claude（セッション）に Claude の chat/cowork セッションを紐づける（https://claude.ai/… の URL） */
  linkSessionUrl(sessionId: string, url: string): Promise<Session>;
  /** セッションを削除する（このアプリの記録だけ。Claude Desktop 側は消えない） */
  deleteSession(sessionId: string): Promise<void>;
  /** Claude Desktop の一覧と見比べて、いないセッションを足す。listRead は一覧を読めたか。opened=オフィスを開いたとき（Desktop で消えたものも外す） */
  syncSessions(opened: boolean): Promise<{ added: Session[]; listRead: boolean }>;
  /** このアプリから開いたセッションを、読んだことにする */
  markRead(sessionId: string): Promise<void>;
  /** セッションを部署に入れる・移す。null なら部署から外して未配属にする */
  assignDepartment(sessionId: string, departmentId: string | null): Promise<Session>;
  /** プロダクトを作る（費用・売上実績は空） */
  createProduct(departmentId: string, input: ProductInput): Promise<Product>;
  /** プロダクトを編集して、編集後のプロダクト（費用・売上実績つき）を返す */
  updateProduct(productId: string, input: ProductInput): Promise<Product>;
  /** プロダクトを削除する（費用・売上実績も消える） */
  deleteProduct(productId: string): Promise<void>;
  /** 費用（costs）・売上実績（sales）の行を追加する */
  addLedgerRow(kind: LedgerKind, productId: string, row: { item: string; amount: number }): Promise<LedgerRow>;
  /** 費用・売上実績の行を編集する */
  updateLedgerRow(kind: LedgerKind, productId: string, rowId: string, row: { item: string; amount: number }): Promise<LedgerRow>;
  /** 費用・売上実績の行を削除する */
  deleteLedgerRow(kind: LedgerKind, productId: string, rowId: string): Promise<void>;
  createShelfItem(departmentId: string, input: ShelfItemInput): Promise<ShelfItem>;
  updateShelfItem(id: string, input: ShelfItemInput): Promise<ShelfItem>;
  deleteShelfItem(id: string): Promise<void>;
  getTasks(): Promise<Task[]>;
  createTask(input: TaskInput): Promise<Task>;
  /** タスクの送った項目だけを変える（期間は開始日と終了日をそろえて送る） */
  updateTask(taskId: string, patch: Partial<TaskInput>): Promise<Task>;
  deleteTask(taskId: string): Promise<void>;
  /** タスクに参照資料を1つ足す */
  addTaskFile(taskId: string, file: File): Promise<TaskFile>;
  deleteTaskFile(taskId: string, fileId: string): Promise<void>;
  /** タスクを Claude に頼む（steps=手順の具体化 / work=作業）。担当がいなければセッションを発行する */
  startTask(taskId: string, job: TaskJob): Promise<TaskStart>;
  /** タスクかチケットの担当に、すでにあるセッションの URL を紐づける */
  linkTaskUrl(task: Task, url: string): Promise<TaskLink>;
  /** Jira のチケット。sync=true なら、いま取得し直す */
  getTickets(sync?: boolean): Promise<TicketList>;
  /** ticket は、対象から外れた（完了したなど）なら null。startSkipped は、開始日だけ変えられなかった */
  updateTicket(id: string, patch: TicketPatch): Promise<{ ticket: Task | null; startSkipped: boolean }>;
  /** サブタスクごと消す。subtaskIds は確認したサブタスクで、Jira と違えば消さずに失敗する */
  deleteTicket(id: string, subtaskIds?: string[]): Promise<void>;
  getTicketSubtasks(id: string): Promise<TicketSubtask[]>;
  getTicketMoves(id: string): Promise<TicketMove[]>;
  moveTicket(id: string, moveId: string): Promise<{ ticket: Task | null }>;
  /** チケットを Claude に頼む。moved=false は、Jira を進行中にできなかった */
  startTicket(id: string): Promise<TaskStart & { moved: boolean }>;
  /** すでにあるセッションに貼り付ける指示 */
  getTicketPrompt(id: string): Promise<{ prompt: string }>;
  /** dated=false は、日付の項目に入れられなかった */
  moveTaskToTicket(taskId: string, connectionId: string, place: TicketPlace): Promise<{ ticket: Task | null; key: string; dated: boolean }>;
  /** そのスペースで作れるチケットの種類 */
  getTicketTypes(connectionId: string): Promise<TicketTypes>;
  /** その種類の親にできるチケット（担当は問わない）。text は件名の言葉か番号 */
  getTicketParents(connectionId: string, issueTypeId: string, text: string): Promise<TicketParentOption[]>;
  getTicketConnections(): Promise<TicketConnectionState>;
  testTicketConnection(input: TicketConnectionInput): Promise<TicketProbe>;
  /** id があれば置き換え、無ければ足す */
  saveTicketConnection(input: TicketConnectionInput & TicketMapping, id?: string): Promise<TicketConnectionState>;
  deleteTicketConnection(id: string): Promise<void>;
  /** Jira の API トークンを Keychain に登録する・消す */
  saveTicketToken(token: string): Promise<Pick<TicketConnectionState, 'tokenSource' | 'tokenError'>>;
  deleteTicketToken(): Promise<void>;
}

/** Jira の接続設定。tokenSource は API トークンのある場所（無いか読めなければ null）、tokenError は Keychain を読めなかったわけ */
export interface TicketConnectionState { connections: TicketConnection[]; tokenSource: TokenSource | null; tokenError: string | null }

/** 作成したセッション。Code なら、送信されたセッションと結びつける目印の token が付く。openUrl は、Claude Desktop で始めるリンク */
export type CreatedSession = Session & { linkToken?: string; openUrl?: string };

const PRODUCT_OFFLINE = 'API に接続できないため、プロダクトを保存できません';
const SHELF_OFFLINE = 'API に接続できないため、資料を保存できません';
const TASK_OFFLINE = 'API に接続できないため、タスクを使えません';

export class MockDataSource implements CompanyDataSource {
  async getDepartments() { return DEPARTMENTS; }
  async getSessions() { return SESSIONS; }
  async getScenarios() { return SCENARIOS; }
  async getProducts(): Promise<Product[]> { return []; }
  async getShelfItems(): Promise<ShelfItem[]> { return []; }

  /** モックでは部屋を減らせない（オフィスの組み直しに保存が必要なため） */
  async deleteDepartment(): Promise<void> {
    throw new Error('API に接続できないため、部署を削除できません');
  }

  /** モックでは部屋を増やせない（オフィスの組み直しに保存が必要なため） */

  /** モックでは並び替えられない（区画の置き直しに保存が必要なため） */
  async reorderDepartments(): Promise<Department[]> {
    throw new Error('API に接続できないため、部署を並び替えられません');
  }

  async reorderSessions(): Promise<Session[]> {
    throw new Error('API に接続できないため、セッションを並び替えられません');
  }

  async createDepartment(): Promise<Department> {
    throw new Error('API に接続できないため、部署を追加できません');
  }

  /** モックは保存しない（再読み込みで元に戻る） */
  async renameDepartment(id: string, name: string): Promise<Department> {
    const d = DEPARTMENTS.find((x) => x.id === id);
    if (!d) throw new Error('部署が見つかりません');
    return { ...d, name };
  }

  /** モックは保存しない（再読み込みで消える） */
  async createSession(departmentId: string | null, title: string, kind?: StartKind): Promise<CreatedSession> {
    return { id: `mock-${crypto.randomUUID()}`, title, color: randomClaudeColor(), departmentId, status: 'idle', ...(kind && kind !== 'scheduler' ? { kind } : {}) };
  }

  /** モックは保存しない（再読み込みで元に戻る） */
  async linkClaudeProject(departmentId: string, url: string): Promise<Department> {
    const d = DEPARTMENTS.find((x) => x.id === departmentId);
    if (!d) throw new Error('部署が見つかりません');
    const check = parseClaudeUrl(url);
    if (!check.ok) throw new Error(check.error);
    return { ...d, claudeProjectUrl: check.url };
  }

  /** モックは保存しない（再読み込みで元に戻る） */
  async linkSessionUrl(sessionId: string, url: string): Promise<Session> {
    const check = parseClaudeUrl(url);
    if (!check.ok) throw new Error(check.error);
    const s = SESSIONS.find((x) => x.id === sessionId);
    return { ...(s ?? { id: sessionId, title: 'Claude', color: randomClaudeColor(), departmentId: '', status: 'idle' }), url: check.url };
  }

  /** モックは保存しない（再読み込みで元に戻る） */
  async deleteSession(): Promise<void> {}

  async syncSessions() { return { added: [], listRead: true }; }
  async markRead(): Promise<void> {}
  async assignDepartment(): Promise<Session> { throw new Error('API に接続できないため、部署を変えられません'); }

  /** モックではプロダクトを保存できない */
  async createProduct(): Promise<Product> { throw new Error(PRODUCT_OFFLINE); }
  async updateProduct(): Promise<Product> { throw new Error(PRODUCT_OFFLINE); }
  async deleteProduct(): Promise<void> { throw new Error(PRODUCT_OFFLINE); }
  async addLedgerRow(): Promise<LedgerRow> { throw new Error(PRODUCT_OFFLINE); }
  async updateLedgerRow(): Promise<LedgerRow> { throw new Error(PRODUCT_OFFLINE); }
  async deleteLedgerRow(): Promise<void> { throw new Error(PRODUCT_OFFLINE); }

  async createShelfItem(): Promise<ShelfItem> { throw new Error(SHELF_OFFLINE); }
  async updateShelfItem(): Promise<ShelfItem> { throw new Error(SHELF_OFFLINE); }
  async deleteShelfItem(): Promise<void> { throw new Error(SHELF_OFFLINE); }

  async getTasks(): Promise<Task[]> { throw new Error(TASK_OFFLINE); }
  async createTask(): Promise<Task> { throw new Error(TASK_OFFLINE); }
  async updateTask(): Promise<Task> { throw new Error(TASK_OFFLINE); }
  async deleteTask(): Promise<void> { throw new Error(TASK_OFFLINE); }
  async addTaskFile(): Promise<TaskFile> { throw new Error(TASK_OFFLINE); }
  async deleteTaskFile(): Promise<void> { throw new Error(TASK_OFFLINE); }
  async startTask(): Promise<TaskStart> { throw new Error(TASK_OFFLINE); }
  async linkTaskUrl(): Promise<TaskLink> { throw new Error(TASK_OFFLINE); }
  async getTickets(): Promise<TicketList> { throw new Error(TASK_OFFLINE); }
  async updateTicket(): Promise<never> { throw new Error(TASK_OFFLINE); }
  async deleteTicket(): Promise<void> { throw new Error(TASK_OFFLINE); }
  async getTicketSubtasks(): Promise<never> { throw new Error(TASK_OFFLINE); }
  async getTicketMoves(): Promise<never> { throw new Error(TASK_OFFLINE); }
  async moveTicket(): Promise<never> { throw new Error(TASK_OFFLINE); }
  async startTicket(): Promise<never> { throw new Error(TASK_OFFLINE); }
  async getTicketPrompt(): Promise<never> { throw new Error(TASK_OFFLINE); }
  async moveTaskToTicket(): Promise<never> { throw new Error(TASK_OFFLINE); }
  async getTicketTypes(): Promise<never> { throw new Error(TASK_OFFLINE); }
  async getTicketParents(): Promise<never> { throw new Error(TASK_OFFLINE); }
  async getTicketConnections(): Promise<never> { throw new Error(TASK_OFFLINE); }
  async testTicketConnection(): Promise<never> { throw new Error(TASK_OFFLINE); }
  async saveTicketConnection(): Promise<never> { throw new Error(TASK_OFFLINE); }
  async deleteTicketConnection(): Promise<never> { throw new Error(TASK_OFFLINE); }
  async saveTicketToken(): Promise<never> { throw new Error(TASK_OFFLINE); }
  async deleteTicketToken(): Promise<never> { throw new Error(TASK_OFFLINE); }

  /** モックは保存しない（再読み込みで元に戻る） */
  async renameSession(sessionId: string, title: string): Promise<Session> {
    const s = SESSIONS.find((x) => x.id === sessionId);
    if (!s) throw new Error('セッションが見つかりません');
    return { ...s, title };
  }
}

/** API がエラーを返した（status は HTTP のステータス） */
export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

/** 相手（プロダクト・行など）がサーバーに無かった */
export const isNotFound = (e: unknown): boolean => e instanceof ApiError && e.status === 404;

/** API サーバー（server/）から取得する。開発時は Vite が /api をプロキシする */
export class HttpDataSource implements CompanyDataSource {
  constructor(private readonly baseUrl: string) {}

  private async request<T>(path: string, init?: RequestInit): Promise<T> {
    const res = await fetch(`${this.baseUrl}${path}`, init);
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as { error?: string } | null;
      throw new ApiError(body?.error ?? `${res.status} ${res.statusText}: ${path}`, res.status);
    }
    return res.json() as Promise<T>;
  }

  private get<T>(path: string): Promise<T> {
    return this.request<T>(path);
  }

  getDepartments() { return this.get<Department[]>('/departments'); }
  getSessions() { return this.get<Session[]>('/sessions'); }
  getScenarios() { return this.get<Scenario[]>('/scenarios'); }
  getProducts() { return this.get<Product[]>('/products'); }
  getShelfItems() { return this.get<ShelfItem[]>('/shelf-items'); }

  renameDepartment(id: string, name: string) {
    return this.request<Department>(`/departments/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name }),
    });
  }

  createSession(departmentId: string | null, title: string, kind?: StartKind) {
    return this.request<CreatedSession>('/sessions', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ departmentId, title, ...(kind ? { kind } : {}) }),
    });
  }

  async deleteDepartment(departmentId: string): Promise<void> {
    const res = await fetch(`${this.baseUrl}/departments/${encodeURIComponent(departmentId)}`, { method: 'DELETE' });
    if (!res.ok && res.status !== 404) {
      const body = (await res.json().catch(() => null)) as { error?: string } | null;
      throw new Error(body?.error ?? `${res.status} ${res.statusText}`);
    }
  }

  reorderDepartments(ids: string[]) {
    return this.request<Department[]>('/departments/order', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ids }),
    });
  }

  reorderSessions(ids: string[]) {
    return this.request<Session[]>('/sessions/order', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ids }),
    });
  }

  createDepartment(name: string) {
    return this.request<Department>('/departments', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name }),
    });
  }

  linkClaudeProject(departmentId: string, url: string) {
    return this.request<Department>(`/departments/${encodeURIComponent(departmentId)}/claude-project`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url }),
    });
  }

  renameSession(sessionId: string, title: string) {
    return this.request<Session>(`/sessions/${encodeURIComponent(sessionId)}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title }),
    });
  }

  async deleteSession(sessionId: string): Promise<void> {
    const res = await fetch(`${this.baseUrl}/sessions/${encodeURIComponent(sessionId)}`, { method: 'DELETE' });
    if (!res.ok && res.status !== 404) {
      const body = (await res.json().catch(() => null)) as { error?: string } | null;
      throw new Error(body?.error ?? `${res.status} ${res.statusText}`);
    }
  }

  linkSessionUrl(sessionId: string, url: string) {
    return this.request<Session>(`/sessions/${encodeURIComponent(sessionId)}/claude-session`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url }),
    });
  }

  /** JSON を送って JSON を受け取る */
  private send<T>(method: 'POST' | 'PATCH' | 'PUT', path: string, body: unknown): Promise<T> {
    return this.request<T>(path, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  }

  /** DELETE（204 は本文なし。すでに無い 404 も成功として扱う） */
  private async remove(path: string): Promise<void> {
    const res = await fetch(`${this.baseUrl}${path}`, { method: 'DELETE' });
    if (!res.ok && res.status !== 404) {
      const body = (await res.json().catch(() => null)) as { error?: string } | null;
      throw new Error(body?.error ?? `${res.status} ${res.statusText}`);
    }
  }

  private rowsPath(kind: LedgerKind, productId: string, rowId?: string): string {
    const base = `/products/${encodeURIComponent(productId)}/${kind}`;
    return rowId ? `${base}/${encodeURIComponent(rowId)}` : base;
  }

  syncSessions(opened: boolean) {
    return this.request<{ added: Session[]; listRead: boolean }>('/sessions/sync', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ opened }),
    });
  }

  markRead(sessionId: string) {
    return this.request<void>(`/sessions/${encodeURIComponent(sessionId)}/read`, { method: 'POST' });
  }

  assignDepartment(sessionId: string, departmentId: string | null) {
    return this.request<Session>(`/sessions/${encodeURIComponent(sessionId)}/department`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ departmentId }),
    });
  }

  createProduct(departmentId: string, input: ProductInput) {
    return this.send<Product>('POST', '/products', { departmentId, ...input });
  }

  updateProduct(productId: string, input: ProductInput) {
    return this.send<Product>('PATCH', `/products/${encodeURIComponent(productId)}`, input);
  }

  deleteProduct(productId: string) {
    return this.remove(`/products/${encodeURIComponent(productId)}`);
  }

  addLedgerRow(kind: LedgerKind, productId: string, row: { item: string; amount: number }) {
    return this.send<LedgerRow>('POST', this.rowsPath(kind, productId), row);
  }

  updateLedgerRow(kind: LedgerKind, productId: string, rowId: string, row: { item: string; amount: number }) {
    return this.send<LedgerRow>('PATCH', this.rowsPath(kind, productId, rowId), row);
  }

  deleteLedgerRow(kind: LedgerKind, productId: string, rowId: string) {
    return this.remove(this.rowsPath(kind, productId, rowId));
  }

  createShelfItem(departmentId: string, input: ShelfItemInput) { return this.send<ShelfItem>('POST', '/shelf-items', { departmentId, ...input }); }
  updateShelfItem(id: string, input: ShelfItemInput) { return this.send<ShelfItem>('PUT', `/shelf-items/${encodeURIComponent(id)}`, input); }
  deleteShelfItem(id: string) { return this.remove(`/shelf-items/${encodeURIComponent(id)}`); }

  getTasks() { return this.get<Task[]>('/tasks'); }
  createTask(input: TaskInput) { return this.send<Task>('POST', '/tasks', input); }
  updateTask(taskId: string, patch: Partial<TaskInput>) { return this.send<Task>('PATCH', `/tasks/${encodeURIComponent(taskId)}`, patch); }
  deleteTask(taskId: string) { return this.remove(`/tasks/${encodeURIComponent(taskId)}`); }
  addTaskFile(taskId: string, file: File) {
    return this.request<TaskFile>(`/tasks/${encodeURIComponent(taskId)}/files?name=${encodeURIComponent(file.name)}`, {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream' },
      body: file,
    });
  }
  deleteTaskFile(taskId: string, fileId: string) { return this.remove(`/tasks/${encodeURIComponent(taskId)}/files/${encodeURIComponent(fileId)}`); }
  startTask(taskId: string, job: TaskJob) { return this.send<TaskStart>('POST', `/tasks/${encodeURIComponent(taskId)}/start`, { job }); }
  linkTaskUrl(task: Task, url: string) { return this.send<TaskLink>('PUT', `/${task.ticket ? 'tickets' : 'tasks'}/${encodeURIComponent(task.id)}/claude-session`, { url }); }

  private ticketPath(id: string, rest = ''): string { return `/tickets/${encodeURIComponent(id)}${rest}`; }
  getTickets(sync = false) { return sync ? this.send<TicketList>('POST', '/tickets/sync', {}) : this.get<TicketList>('/tickets'); }
  updateTicket(id: string, patch: TicketPatch) { return this.send<{ ticket: Task | null; startSkipped: boolean }>('PATCH', this.ticketPath(id), patch); }
  deleteTicket(id: string, subtaskIds: string[] = []) { return this.remove(this.ticketPath(id, subtaskIds.length ? `?subtasks=${subtaskIds.map(encodeURIComponent).join(',')}` : '')); }
  getTicketSubtasks(id: string) { return this.get<TicketSubtask[]>(this.ticketPath(id, '/subtasks')); }
  getTicketMoves(id: string) { return this.get<TicketMove[]>(this.ticketPath(id, '/transitions')); }
  moveTicket(id: string, moveId: string) { return this.send<{ ticket: Task | null }>('POST', this.ticketPath(id, '/transitions'), { moveId }); }
  startTicket(id: string) { return this.send<TaskStart & { moved: boolean }>('POST', this.ticketPath(id, '/start'), {}); }
  getTicketPrompt(id: string) { return this.get<{ prompt: string }>(this.ticketPath(id, '/prompt')); }
  getTicketTypes(connectionId: string) { return this.get<TicketTypes>(`/ticket-connections/${encodeURIComponent(connectionId)}/issue-types`); }
  getTicketParents(connectionId: string, issueTypeId: string, text: string) { return this.get<TicketParentOption[]>(`/ticket-connections/${encodeURIComponent(connectionId)}/parents?${new URLSearchParams({ issueTypeId, q: text })}`); }
  moveTaskToTicket(taskId: string, connectionId: string, place: TicketPlace) { return this.send<{ ticket: Task | null; key: string; dated: boolean }>('POST', `/tasks/${encodeURIComponent(taskId)}/move-to-ticket`, { connectionId, ...place }); }
  getTicketConnections() { return this.get<TicketConnectionState>('/ticket-connections'); }
  testTicketConnection(input: TicketConnectionInput) { return this.send<TicketProbe>('POST', '/ticket-connections/test', input); }
  saveTicketConnection(input: TicketConnectionInput & TicketMapping, id?: string) {
    return id ? this.send<TicketConnectionState>('PUT', `/ticket-connections/${encodeURIComponent(id)}`, input) : this.send<TicketConnectionState>('POST', '/ticket-connections', input);
  }
  deleteTicketConnection(id: string) { return this.remove(`/ticket-connections/${encodeURIComponent(id)}`); }
  saveTicketToken(token: string) { return this.send<Pick<TicketConnectionState, 'tokenSource' | 'tokenError'>>('PUT', '/ticket-token', { token }); }
  deleteTicketToken() { return this.remove('/ticket-token'); }
}

export interface LoadedData {
  departments: Department[];
  sessions: Session[];
  scenarios: Scenario[];
  products: Product[];
  shelfItems: ShelfItem[];
  /** 以降の更新（部署名の変更など）に使うデータ取得口 */
  source: CompanyDataSource;
  /** API に繋がらずモックで表示しているとき true */
  fallback: boolean;
}

async function loadFrom(ds: CompanyDataSource) {
  const [departments, sessions, scenarios, products, shelfItems] = await Promise.all([
    ds.getDepartments(), ds.getSessions(), ds.getScenarios(), ds.getProducts(), ds.getShelfItems(),
  ]);
  return { departments, sessions, scenarios, products, shelfItems };
}

/** API（= DB）から読み込む。失敗したらモックデータで表示を続ける */
export async function loadData(): Promise<LoadedData> {
  const base = (import.meta.env.VITE_API_BASE as string | undefined) ?? '/api';
  const http = new HttpDataSource(base);
  try {
    return { ...(await loadFrom(http)), source: http, fallback: false };
  } catch (e) {
    console.warn('[claude-office] API に接続できないためモックデータを使います', e);
    const mock = new MockDataSource();
    return { ...(await loadFrom(mock)), source: mock, fallback: true };
  }
}
