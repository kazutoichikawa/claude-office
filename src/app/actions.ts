import type { CompanyDataSource, TicketConnectionState } from '@/services/dataSource';
import { isNotFound } from '@/services/dataSource';
import type { Department, LedgerKind, NewSessionKind, ProductInput, Session, ShelfItemInput, StartKind, Task, TaskInput, TaskStatus } from '@/domain/types';
import type { TicketConnectionInput, TicketList, TicketMapping, TicketMove, TicketParentOption, TicketPlace, TicketProbe, TicketSubtask, TicketTypes } from '@/domain/ticket';
import type { LatestRuns } from '@/domain/latestRun';
import type { UnreadMap } from '@/domain/unread';
import { agentStateOf, desktopOpenUrl, newSessionOpenUrl, sessionOpenUrl } from '@/domain/sessionState';
import { shownTasks, TASK_STATUS_LOOK } from '@/domain/taskPlan';
import { checkTaskFile } from '@/domain/taskFiles';
import { crewOf, factoryCrew, isUnsent, targetKind, type TaskAction, taskAction, taskPrompt, type TaskStart, taskOnlyIds } from '@/domain/taskWork';
import { toClaudeDesktopUrl } from '@/domain/rules';
import type { Action, AppState } from '@/app/store';
import { agentIdOf, crewIdOf, parentIdOf } from '@/app/ids';
import { ticketFamily } from '@/domain/ticketFamily';

export type Result = { ok: true } | { ok: false; error: string };

export interface Actions {
  // 部署
  renameDepartment(zoneId: string, name: string): Promise<{ ok: true; name: string } | { ok: false; error: string }>;
  reorderDepartments(ids: string[]): Promise<boolean>;
  /** 一覧のセッションを並び替える（同じ部署のセッションの ID を、新しい順に） */
  reorderSessions(ids: string[]): Promise<boolean>;
  createDepartment(name: string): Promise<Result>;
  deleteDepartment(zoneId: string): Promise<Result>;
  linkProject(zoneId: string, url: string): Promise<Result>;
  // Claude（セッション）。agentId は `claude:${session.id}`
  /** zoneId が null なら、部署に属さない（未配属） */
  addSession(zoneId: string | null, name: string, kind?: StartKind): Promise<{ ok: true; agentId: string; openUrl: string } | { ok: false; error: string }>;
  renameSession(agentId: string, name: string): Promise<Result>;
  deleteSession(agentId: string): Promise<Result>;
  linkSession(agentId: string, url: string, open?: boolean): Promise<Result>;
  /** Claude Desktop の一覧との差分を足す。first はオフィスを開いて最初の1回（読めなければ知らせる）。opened はオフィスを開いたとき（Desktop で消えたものも外す） */
  syncSessions(first?: boolean, opened?: boolean): Promise<void>;
  /** Claude を部署に入れる（別の部署にいれば移す） */
  assignDepartment(agentId: string, zoneId: string | null): Promise<Result>;
  suggestName(zoneId: string | null): string;
  // プロダクト
  createProduct(zoneId: string, input: ProductInput): Promise<{ ok: true; id: string } | { ok: false; error: string }>;
  updateProduct(productId: string, input: ProductInput): Promise<Result>;
  deleteProduct(productId: string): Promise<Result>;
  addRow(kind: LedgerKind, productId: string, row: { item: string; amount: number }): Promise<Result>;
  updateRow(kind: LedgerKind, productId: string, rowId: string, row: { item: string; amount: number }): Promise<Result>;
  removeRow(kind: LedgerKind, productId: string, rowId: string): Promise<Result>;
  // 本棚の資料
  /** id があれば書き換え、無ければ足す */
  saveShelfItem(zoneId: string, input: ShelfItemInput, id?: string): Promise<{ ok: true; id: string } | { ok: false; error: string }>;
  deleteShelfItem(id: string): Promise<Result>;
  // タスク
  loadTasks(): Promise<Result>;
  /** タスクを作り、続けて参照資料を送る。送れなかった資料があれば fileError（タスクは残る） */
  createTask(input: TaskInput, files?: File[]): Promise<{ ok: true; taskId: string; fileError: string } | { ok: false; error: string }>;
  /** 参照資料を足す。送れなかったものがあれば、名前と理由を返す（送れたものは残る） */
  addTaskFiles(taskId: string, files: File[]): Promise<Result>;
  deleteTaskFile(taskId: string, fileId: string): Promise<Result>;
  /** 画面を先に変えてから保存する。保存できなければ元に戻す */
  updateTask(taskId: string, patch: Partial<TaskInput>): Promise<Result>;
  /** subtaskIds は、一緒に消すと確認した Jira のサブタスク */
  deleteTask(taskId: string, subtaskIds?: string[]): Promise<Result>;
  /** 工場で Claude を持ち場（か出荷口）に落とした：受け持っているタスクのステータスを変える */
  moveOnFactory(agentId: string, status: TaskStatus): Promise<Result>;
  /** 担当に、すでにあるセッションの URL を紐づける（担当がいなければ作る） */
  linkTask(taskId: string, url: string): Promise<Result>;
  /** タスクのボタン（手順を作成・作業開始・作業確認）。patch があれば、先に保存する。始められたら、開いている編集画面は閉じる */
  runTask(taskId: string, patch?: Partial<TaskInput>, action?: TaskAction | null): Promise<Result>;
  // Jira のチケット（tasks の中の、ticket が付いたもの。updateTask・deleteTask・runTask はチケットにも使える）
  /** いますぐ取得する */
  syncTickets(): Promise<Result>;
  getTicketMoves(ticketId: string): Promise<TicketMove[]>;
  getTicketSubtasks(ticketId: string): Promise<TicketSubtask[]>;
  moveTicket(ticketId: string, move: TicketMove): Promise<Result>;
  getTicketTypes(connectionId: string): Promise<TicketTypes>;
  getTicketParents(connectionId: string, issueTypeId: string, text: string): Promise<TicketParentOption[]>;
  moveTaskToTicket(taskId: string, connectionId: string, place: TicketPlace): Promise<Result>;
  getTicketConnections(): Promise<TicketConnectionState>;
  testTicketConnection(input: TicketConnectionInput): Promise<{ ok: true; probe: TicketProbe } | { ok: false; error: string }>;
  /** id があれば置き換え、無ければ足す */
  saveTicketConnection(input: TicketConnectionInput & TicketMapping, id?: string): Promise<Result>;
  deleteTicketConnection(id: string): Promise<Result>;
  /** Jira の API トークンを Keychain に登録する・消す */
  saveTicketToken(token: string): Promise<Result>;
  deleteTicketToken(): Promise<Result>;
  // 共通
  openUrl(url: string): void;
  /** 紐づいたセッションを Claude Desktop で開く。開けるものが無ければ false */
  openSession(session: Session, behind?: boolean): boolean;
  toast(text: string): void;
}

const failure = (e: unknown, fallbackMsg: string) => ({ ok: false as const, error: e instanceof Error ? e.message : fallbackMsg });

/** 文字をコピーする。ボタンを押した直後に、待たずに呼ぶ（間があくとブラウザが断る） */
async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** あとから決まる文字をコピーする（取得を待つあいだに、ブラウザに断られないように） */
async function copyLater(text: Promise<string>): Promise<boolean> {
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'text/plain': text.then((t) => new Blob([t], { type: 'text/plain' })) })]);
    return true;
  } catch {
    return false;
  }
}

export function makeActions(
  source: CompanyDataSource,
  getState: () => AppState,
  dispatch: (a: Action) => void,
  fallback: boolean,
): Actions {
  const toast = (text: string) => dispatch({ type: 'toast/show', text });
  const openUrl = (url: string) => {
    window.location.href = url; // claude:// → Claude Desktop が開く
  };
  /** Mac アプリなら、オフィスを手前に残したまま裏で開く（mac/main.swift が受け取り、mac/behind.swift が開く）。ブラウザではふつうに開く */
  const openBehind = (url: string) => {
    const shell = (window as { webkit?: { messageHandlers?: { openBehind?: { postMessage(url: string): void } } } }).webkit?.messageHandlers?.openBehind;
    if (shell) shell.postMessage(url);
    else openUrl(url);
  };
  /** 知らせに出す Claude の名前。「タスク」のタブでは、受け持つタスクの名前 */
  const nameOf = (session: Session) => (getState().view === 'tasks' && crewOf(getState().tasks).get(session.id)?.title) || session.title;
  const openSession = (session: Session, behind = false) => {
    const { [session.id]: unread, ...rest } = getState().unread;
    const url = sessionOpenUrl(session, getState().latestRuns[session.id]?.url ?? unread?.url);
    if (!url) return false;
    dispatch({ type: 'unread/set', unread: rest });
    void source.markRead(session.id).catch(() => {}); // 届かなくても、Desktop で読めば消える
    toast(`「${nameOf(session)}」のセッションを開きます`);
    (behind ? openBehind : openUrl)(url);
    return true;
  };
  const sessionOfAgent = (agentId: string) => getState().sessions.find((s) => agentIdOf(s.id) === agentId);
  const productOf = (id: string) => getState().products.find((p) => p.id === id);
  const noSession = { ok: false as const, error: 'この Claude のセッションが見つかりません' };
  /** 別の画面などで先に消されていたプロダクトを、画面のデータからも外す */
  const dropProduct = (productId: string) => dispatch({ type: 'products/remove', id: productId });

  const closeForm = () => {
    if (getState().dialog?.kind === 'taskForm') dispatch({ type: 'dialog/close' });
  };
  /** 頼んだタスクのセッションを Claude Desktop で開く。paste=指示はコピーしてあり、すでにあるセッションに貼り付けてもらう */
  const openStarted = (started: TaskStart, paste: boolean, kind: NewSessionKind) => {
    dispatch({ type: 'sessions/upsert', session: started.session });
    dispatch({ type: 'tasks/upsert', task: started.task });
    closeForm();
    if (paste) openSession(started.session);
    else openUrl(started.openUrl);
    // チャット・Cowork は、紐づくのを待つ画面を出す（だめなら、そこで URL を貼ってもらう）
    if (!paste && kind !== 'code') dispatch({ type: 'dialog/open', dialog: { kind: 'newChatUrl', agentId: agentIdOf(started.session.id), sessionKind: kind, openUrl: started.openUrl } });
    const attach = kind !== 'code' && started.task.files.length ? '参照資料を添付してから、' : '';
    toast(paste ? `指示をコピーしました。開いたセッションに貼り付けて（⌘V）、${attach}送信してください` : `指示を入れて開きます。Claude Desktop で${attach}送信すると始まります`);
  };

  // ---------- Jira のチケット ----------
  /** 変えたあとのチケット。null は、完了などで対象から外れた */
  const takeTicket = (id: string, ticket: Task | null) => dispatch(ticket ? { type: 'tasks/upsert', task: ticket } : { type: 'tasks/remove', id });

  /** チケットのボタン（作業開始・作業確認） */
  const runTicket = async (now: Task, patch: Partial<TaskInput>): Promise<Result> => {
    const task = { ...now, ...patch };
    const session = getState().sessions.find((s) => s.id === task.sessionId);
    const starts = taskAction(task, session)?.run === 'start';
    const saved: Promise<Result> = Object.keys(patch).length ? self.updateTask(now.id, patch) : Promise.resolve({ ok: true });
    if (!starts) {
      const res = await saved;
      if (!res.ok) return res;
      if (!session || !openSession(session)) return { ok: false, error: '開けるセッションがありません' };
      closeForm();
      return { ok: true };
    }
    const paste = !!session && !isUnsent(session);
    const kind = targetKind(task, session);
    // 説明文はサーバーが Jira から取ってくるので、待つ前にコピーを始めておく
    const copied = paste ? copyLater(saved.then(() => source.getTicketPrompt(now.id)).then((r) => r.prompt)) : null;
    const res = await saved;
    if (!res.ok) return res;
    if (copied && !(await copied)) return { ok: false, error: '指示をコピーできませんでした。もう一度押してください' };
    try {
      const started = await source.startTicket(now.id);
      openStarted(started, paste, kind);
      if (!started.moved) {
        if (!getState().dialog && (paste || kind === 'code')) dispatch({ type: 'dialog/open', dialog: { kind: 'moveTicket', taskId: now.id } });
        toast('始めましたが、Jira は進行中にできませんでした。ステータスを選んでください');
      }
      return { ok: true };
    } catch (e) {
      return failure(e, 'チケットを始められませんでした');
    }
  };

  const self: Actions = {
    // ---------- 部署 ----------
    renameDepartment: async (zoneId, name) => {
      try {
        const updated = await source.renameDepartment(zoneId, name);
        dispatch({ type: 'department/patch', id: zoneId, patch: { name: updated.name } });
        toast(fallback ? 'DB未接続のため、この変更は保存されません' : `部署名を「${updated.name}」に変更しました`);
        return { ok: true, name: updated.name };
      } catch (e) {
        return failure(e, '保存に失敗しました');
      }
    },
    reorderDepartments: async (ids) => {
      try {
        dispatch({ type: 'departments/set', departments: await source.reorderDepartments(ids) });
        toast('部署を並び替えました');
        return true;
      } catch (e) {
        toast(e instanceof Error ? e.message : '並び替えられませんでした');
        return false;
      }
    },
    reorderSessions: async (ids) => {
      const before = new Map(getState().sessions.filter((s) => ids.includes(s.id)).map((s) => [s.id, s.sortOrder]));
      // 保存を待たずに動かし、だめなら元の並びに戻す
      dispatch({ type: 'sessions/order', order: new Map(ids.map((id, i) => [id, i])) });
      try {
        await source.reorderSessions(ids);
        return true;
      } catch (e) {
        dispatch({ type: 'sessions/order', order: before });
        toast(e instanceof Error ? e.message : '並び替えられませんでした');
        return false;
      }
    },
    createDepartment: async (name) => {
      try {
        const dept: Department = await source.createDepartment(name);
        dispatch({ type: 'departments/set', departments: [...getState().departments, dept] });
        // 新しい部署への視点の移動は useOfficeScene が描き直しのあとに行う
        toast(`部署「${dept.name}」を追加しました`);
        return { ok: true };
      } catch (e) {
        return failure(e, '部署を追加できませんでした');
      }
    },
    deleteDepartment: async (zoneId) => {
      const name = getState().departments.find((d) => d.id === zoneId)?.name ?? '';
      try {
        await source.deleteDepartment(zoneId);
        // サーバーでは部署のセッション・プロダクトも消えている（reducer が画面のデータからも外す）
        dispatch({ type: 'department/remove', id: zoneId });
        toast(`部署「${name}」を削除しました`);
        return { ok: true };
      } catch (e) {
        return failure(e, '部署を削除できませんでした');
      }
    },
    linkProject: async (zoneId, url) => {
      try {
        const updated = await source.linkClaudeProject(zoneId, url);
        dispatch({ type: 'department/patch', id: zoneId, patch: { claudeProjectUrl: updated.claudeProjectUrl } });
        toast(fallback ? 'DB未接続のため、この紐づけは保存されません' : `「${updated.name}」にプロジェクトを紐づけました`);
        if (updated.claudeProjectUrl) openUrl(toClaudeDesktopUrl(updated.claudeProjectUrl));
        return { ok: true };
      } catch (e) {
        return failure(e, '紐づけに失敗しました');
      }
    },

    // ---------- Claude（セッション） ----------
    addSession: async (zoneId, name, kind) => {
      try {
        const { linkToken, openUrl: startUrl, ...created } = await source.createSession(zoneId, name, kind);
        dispatch({ type: 'sessions/upsert', session: created });
        const dept = getState().departments.find((d) => d.id === zoneId)?.name;
        toast(fallback ? 'DB未接続のため、この追加は保存されません' : dept ? `${dept}に「${created.title}」が着席しました` : `部署に属さない「${created.title}」を作りました`);
        return {
          ok: true,
          agentId: agentIdOf(created.id),
          openUrl: startUrl ?? newSessionOpenUrl(kind ?? 'code', { department: dept, name: created.title, token: linkToken }),
        };
      } catch (e) {
        return failure(e, '追加に失敗しました');
      }
    },
    renameSession: async (agentId, name) => {
      const session = sessionOfAgent(agentId);
      if (!session) return noSession;
      try {
        const updated = await source.renameSession(session.id, name);
        dispatch({ type: 'session/patch', id: session.id, patch: { title: updated.title } });
        toast(fallback ? 'DB未接続のため、この変更は保存されません' : `名前を「${updated.title}」に変更しました`);
        return { ok: true };
      } catch (e) {
        return failure(e, '名前を変更できませんでした');
      }
    },
    deleteSession: async (agentId) => {
      const session = sessionOfAgent(agentId);
      if (!session) return noSession;
      try {
        await source.deleteSession(session.id);
        dispatch({ type: 'sessions/remove', id: session.id });
        if (session.url) {
          toast(`「${session.title}」を削除しました。Claude Desktop 側のセッションは開いた画面で削除してください`);
          openUrl(desktopOpenUrl(session.url));
        } else {
          toast(fallback ? 'DB未接続のため、この削除は保存されません' : `「${session.title}」を削除しました`);
        }
        return { ok: true };
      } catch (e) {
        return failure(e, '削除に失敗しました');
      }
    },
    linkSession: async (agentId, url, open = true) => {
      const session = sessionOfAgent(agentId);
      if (!session) return noSession;
      try {
        const updated = await source.linkSessionUrl(session.id, url);
        // 付け替えると Claude Code との連携も変わるので、丸ごと入れ替える
        dispatch({ type: 'sessions/upsert', session: updated });
        const again = agentStateOf(session) !== 'unlinked';
        toast(fallback ? 'DB未接続のため、この紐づけは保存されません' : `「${session.title}」${again ? 'のセッションを付け替えました' : 'にセッションを紐づけました'}`);
        if (open && updated.url) openUrl(desktopOpenUrl(updated.url));
        return { ok: true };
      } catch (e) {
        return failure(e, '紐づけに失敗しました');
      }
    },
    syncSessions: async (first = false, opened = false) => {
      try {
        const { added, listRead } = await source.syncSessions(opened);
        for (const session of added) dispatch({ type: 'sessions/upsert', session });
        if (added.length > 1) toast(`Claude Desktop から ${added.length}件のセッションがやってきました`);
        else if (first && !listRead) toast('Claude Desktop の一覧を読めず、チャットなどは同期できませんでした');
      } catch {
        if (first) toast('Claude Desktop のセッションを同期できませんでした');
      }
    },
    assignDepartment: async (agentId, zoneId) => {
      const session = sessionOfAgent(agentId);
      if (!session) return noSession;
      try {
        const updated = await source.assignDepartment(session.id, zoneId);
        dispatch({ type: 'sessions/upsert', session: updated });
        if (zoneId === null) {
          // タスクを受け持つ未配属の Claude は、オフィスには出ない（taskOnlyIds）
          const { tasks } = getState();
          const where = crewOf(tasks).has(session.id) ? '。「タスク」のタブの工場にいます' : taskOnlyIds(tasks, [updated]).size ? '。受け持ったタスクが完了しているので、オフィスには出ません' : '';
          toast(`「${updated.title}」を部署から外しました${where}`);
          return { ok: true };
        }
        const dept = getState().departments.find((d) => d.id === zoneId)?.name ?? '';
        toast(`「${updated.title}」を「${dept}」に${session.departmentId ? '移しました' : '入れました'}`);
        return { ok: true };
      } catch (e) {
        return failure(e, zoneId === null ? '部署から外せませんでした' : '部署に入れられませんでした');
      }
    },
    suggestName: (zoneId) => {
      const names = new Set(getState().sessions.filter((s) => s.departmentId === zoneId).map((s) => s.title));
      if (!names.has('Claude')) return 'Claude';
      let n = 2;
      while (names.has(`Claude ${n}`)) n++;
      return `Claude ${n}`;
    },

    // ---------- 本棚の資料 ----------
    saveShelfItem: async (zoneId, input, id) => {
      try {
        const item = id ? await source.updateShelfItem(id, input) : await source.createShelfItem(zoneId, input);
        dispatch({ type: 'shelfItems/upsert', item });
        toast(id ? `資料「${item.title}」を保存しました` : `資料「${item.title}」を本棚に入れました`);
        return { ok: true, id: item.id };
      } catch (e) {
        if (id && isNotFound(e)) dispatch({ type: 'shelfItems/remove', id });
        return failure(e, '資料を保存できませんでした');
      }
    },
    deleteShelfItem: async (id) => {
      const title = getState().shelfItems.find((i) => i.id === id)?.title ?? '';
      try {
        await source.deleteShelfItem(id);
      } catch (e) {
        // 別の画面などで先に消されていたら、消えたのと同じ
        if (!isNotFound(e)) return failure(e, '資料を削除できませんでした');
      }
      dispatch({ type: 'shelfItems/remove', id });
      toast(`資料「${title}」を本棚から外しました`);
      return { ok: true };
    },

    // ---------- プロダクト（作成・編集・削除と、費用・売上実績の行） ----------
    createProduct: async (zoneId, input) => {
      try {
        const p = await source.createProduct(zoneId, input);
        dispatch({ type: 'products/upsert', product: p });
        toast(`プロダクト「${p.name}」を追加しました`);
        return { ok: true, id: p.id };
      } catch (e) {
        return failure(e, 'プロダクトを追加できませんでした');
      }
    },
    updateProduct: async (productId, input) => {
      try {
        const p = await source.updateProduct(productId, input);
        dispatch({ type: 'products/upsert', product: p });
        toast(`プロダクト「${p.name}」を保存しました`);
        return { ok: true };
      } catch (e) {
        if (isNotFound(e)) dropProduct(productId);
        return failure(e, 'プロダクトを保存できませんでした');
      }
    },
    deleteProduct: async (productId) => {
      const name = productOf(productId)?.name ?? '';
      try {
        await source.deleteProduct(productId);
        dropProduct(productId);
        toast(`プロダクト「${name}」を削除しました`);
        return { ok: true };
      } catch (e) {
        return failure(e, 'プロダクトを削除できませんでした');
      }
    },
    addRow: async (kind, productId, row) => {
      try {
        const r = await source.addLedgerRow(kind, productId, row);
        dispatch({ type: 'ledger/upsert', productId, ledger: kind, row: r });
        return { ok: true };
      } catch (e) {
        if (isNotFound(e)) dropProduct(productId); // 行の追加の 404 はプロダクトが無いとき
        return failure(e, '保存できませんでした');
      }
    },
    updateRow: async (kind, productId, rowId, row) => {
      try {
        const r = await source.updateLedgerRow(kind, productId, rowId, row);
        dispatch({ type: 'ledger/upsert', productId, ledger: kind, row: r });
        return { ok: true };
      } catch (e) {
        if (isNotFound(e)) dispatch({ type: 'ledger/remove', productId, ledger: kind, rowId });
        return failure(e, '保存できませんでした');
      }
    },
    removeRow: async (kind, productId, rowId) => {
      try {
        await source.deleteLedgerRow(kind, productId, rowId);
        dispatch({ type: 'ledger/remove', productId, ledger: kind, rowId });
        return { ok: true };
      } catch (e) {
        return failure(e, '削除できませんでした');
      }
    },

    // ---------- タスク ----------
    loadTasks: async () => {
      try {
        const [tasks, tickets] = await Promise.all([source.getTasks(), source.getTickets().catch(() => null)]);
        // チケットを読めなければ、前のものを残す
        dispatch({ type: 'tasks/set', tasks: [...tasks, ...(tickets ? [] : (getState().tasks ?? []).filter((t) => t.ticket))] });
        if (tickets) dispatch({ type: 'tickets/set', ...tickets });
        return { ok: true };
      } catch (e) {
        return failure(e, 'タスクを読み込めませんでした');
      }
    },
    createTask: async (input, files = []) => {
      let task: Task;
      try {
        task = await source.createTask(input);
      } catch (e) {
        return failure(e, 'タスクを追加できませんでした');
      }
      dispatch({ type: 'tasks/upsert', task });
      const sent = await self.addTaskFiles(task.id, files);
      return { ok: true, taskId: task.id, fileError: sent.ok ? '' : sent.error };
    },
    addTaskFiles: async (taskId, files) => {
      const errors: string[] = [];
      for (const file of files) {
        const check = checkTaskFile(file.name, file.size);
        try {
          if (!check.ok) throw new Error(check.error);
          const added = await source.addTaskFile(taskId, file);
          const now = getState().tasks?.find((t) => t.id === taskId);
          // 待つあいだに一覧を読み直していたら、もう入っている
          if (now && !now.files.some((f) => f.id === added.id)) dispatch({ type: 'tasks/upsert', task: { ...now, files: [...now.files, added] } });
        } catch (e) {
          errors.push(`「${file.name}」：${e instanceof Error ? e.message : 'アップロードできませんでした'}`);
        }
      }
      return errors.length ? { ok: false, error: `アップロードできなかった参照資料があります。\n${errors.join('\n')}` } : { ok: true };
    },
    deleteTaskFile: async (taskId, fileId) => {
      try {
        await source.deleteTaskFile(taskId, fileId);
        const now = getState().tasks?.find((t) => t.id === taskId);
        if (now) dispatch({ type: 'tasks/upsert', task: { ...now, files: now.files.filter((f) => f.id !== fileId) } });
        return { ok: true };
      } catch (e) {
        return failure(e, '参照資料を消せませんでした');
      }
    },
    updateTask: async (taskId, patch) => {
      const find = () => getState().tasks?.find((t) => t.id === taskId);
      const before = find();
      if (!before) return { ok: false, error: 'タスクが見つかりません' };
      dispatch({ type: 'tasks/upsert', task: { ...before, ...patch } });
      try {
        if (before.ticket) {
          const { title, kind, startDate, endDate } = patch;
          const { ticket, startSkipped } = await source.updateTicket(taskId, { title, kind, startDate, endDate });
          takeTicket(taskId, ticket);
          if (startSkipped) toast(`${before.ticket.key} は期限だけを変えました。このスペースでは開始日を変えられません（設定で項目を選び直せます）`);
        } else await source.updateTask(taskId, patch);
        return { ok: true };
      } catch (e) {
        const now = find();
        if (isNotFound(e)) dispatch({ type: 'tasks/remove', id: taskId });
        else if (now) {
          // 待つあいだに別の項目が変わっていても消さないよう、この操作で変えた項目だけを戻す
          const undo = Object.fromEntries(Object.keys(patch).map((k) => [k, before[k as keyof Task]]));
          dispatch({ type: 'tasks/upsert', task: { ...now, ...undo } });
        }
        return failure(e, 'タスクを保存できませんでした');
      }
    },
    moveOnFactory: async (agentId, status) => {
      const { tasks, hiddenStatuses, sessions } = getState();
      const task = factoryCrew(tasks && shownTasks(tasks, hiddenStatuses), sessions).find((c) => crewIdOf(c) === agentId)?.task;
      if (!task && ticketFamily(tasks).parents.some((p) => parentIdOf(p) === agentId)) return { ok: false, error: '自分の担当ではないチケットなので、Jira で変えてください' };
      if (!task) return { ok: false, error: 'この Claude のタスクが見つかりません' };
      if (task.ticket) {
        // Jira のステータスはスペースごとに違うので、選んでもらう
        dispatch({ type: 'dialog/open', dialog: { kind: 'moveTicket', taskId: task.id } });
        return { ok: false, error: 'Jira のステータスを選んでください' };
      }
      const res = await self.updateTask(task.id, { status });
      if (res.ok) toast(status === 'done' ? `「${task.title}」が完了しました` : `「${task.title}」を${TASK_STATUS_LOOK[status].label}にしました`);
      return res;
    },

    deleteTask: async (taskId, subtaskIds) => {
      const task = getState().tasks?.find((t) => t.id === taskId);
      const title = task?.title ?? '';
      try {
        await (task?.ticket ? source.deleteTicket(taskId, subtaskIds) : source.deleteTask(taskId));
        dispatch({ type: 'tasks/remove', id: taskId });
        toast(task?.ticket ? `${task.ticket.key} を Jira から削除しました` : `タスク「${title}」を削除しました`);
        return { ok: true };
      } catch (e) {
        return failure(e, 'タスクを削除できませんでした');
      }
    },

    linkTask: async (taskId, url) => {
      const now = getState().tasks?.find((t) => t.id === taskId);
      if (!now) return { ok: false, error: 'タスクが見つかりません' };
      try {
        const { task, session } = await source.linkTaskUrl(now, url);
        dispatch({ type: 'sessions/upsert', session });
        dispatch({ type: 'tasks/upsert', task });
        toast(`「${task.title}」にセッションを紐づけました`);
        return { ok: true };
      } catch (e) {
        return failure(e, '紐づけに失敗しました');
      }
    },

    runTask: async (taskId, patch = {}, chosen) => {
      const now = getState().tasks?.find((t) => t.id === taskId);
      if (!now) return { ok: false, error: 'タスクが見つかりません' };
      const task = { ...now, ...patch };
      const session = getState().sessions.find((s) => s.id === task.sessionId);
      if (now.ticket) return runTicket(now, patch);
      const action = chosen ?? taskAction(task, session);
      if (!action) return { ok: false, error: '完了したタスクです' };
      const starts = action.run === 'start';
      // すでにあるセッションには、リンクで文章を渡せない。指示をコピーして、貼り付けてもらう
      const paste = starts && !!session && !isUnsent(session);
      const kind = targetKind(task, session);
      const copied = paste ? copyText(taskPrompt(task, action.job, { kind })) : null;
      try {
        if (Object.keys(patch).length) dispatch({ type: 'tasks/upsert', task: await source.updateTask(taskId, patch) });
        if (!starts) {
          if (!session || !openSession(session)) return { ok: false, error: '開けるセッションがありません' };
          closeForm();
          return { ok: true };
        }
        if (copied && !(await copied)) return { ok: false, error: '指示をコピーできませんでした。もう一度押してください' };
        openStarted(await source.startTask(taskId, action.job), paste, kind);
        return { ok: true };
      } catch (e) {
        return failure(e, 'タスクを始められませんでした');
      }
    },

    // ---------- Jira のチケット ----------
    syncTickets: async () => {
      try {
        const list = await source.getTickets(true);
        dispatch({ type: 'tickets/set', ...list });
        return list.sync.error ? { ok: false, error: list.sync.error } : { ok: true };
      } catch (e) {
        return failure(e, 'チケットを取得できませんでした');
      }
    },
    getTicketMoves: (ticketId) => source.getTicketMoves(ticketId),
    getTicketSubtasks: (ticketId) => source.getTicketSubtasks(ticketId),
    moveTicket: async (ticketId, move) => {
      const key = getState().tasks?.find((t) => t.id === ticketId)?.ticket?.key ?? '';
      try {
        takeTicket(ticketId, (await source.moveTicket(ticketId, move.id)).ticket);
        toast(move.to === 'done' ? `${key} が完了しました` : `${key} を「${move.toName}」にしました`);
        return { ok: true };
      } catch (e) {
        return failure(e, 'ステータスを変えられませんでした');
      }
    },
    getTicketTypes: (connectionId) => source.getTicketTypes(connectionId),
    getTicketParents: (connectionId, issueTypeId, text) => source.getTicketParents(connectionId, issueTypeId, text),
    moveTaskToTicket: async (taskId, connectionId, place) => {
      try {
        const { ticket, key, dated } = await source.moveTaskToTicket(taskId, connectionId, place);
        if (ticket) {
          dispatch({ type: 'tasks/moved', from: taskId, to: ticket.id });
          dispatch({ type: 'tasks/upsert', task: ticket });
        } else dispatch({ type: 'tasks/remove', id: taskId });
        toast(dated ? `Jira に ${key} を作って移しました` : `Jira に ${key} を作って移しました（日付は説明文に入れました）`);
        return { ok: true };
      } catch (e) {
        return failure(e, 'Jira に移せませんでした');
      }
    },
    getTicketConnections: () => source.getTicketConnections(),
    testTicketConnection: async (input) => {
      try {
        return { ok: true, probe: await source.testTicketConnection(input) };
      } catch (e) {
        return failure(e, '接続を確かめられませんでした');
      }
    },
    saveTicketConnection: async (input, id) => {
      try {
        await source.saveTicketConnection(input, id);
        await self.loadTasks();
        toast('Jira との連携を保存しました');
        return { ok: true };
      } catch (e) {
        return failure(e, '設定を保存できませんでした');
      }
    },
    deleteTicketConnection: async (id) => {
      try {
        await source.deleteTicketConnection(id);
        await self.loadTasks();
        return { ok: true };
      } catch (e) {
        return failure(e, '連携を外せませんでした');
      }
    },
    saveTicketToken: async (token) => {
      try {
        await source.saveTicketToken(token);
        toast('API トークンを Keychain に保存しました');
        return { ok: true };
      } catch (e) {
        return failure(e, 'API トークンを保存できませんでした');
      }
    },
    deleteTicketToken: async () => {
      try {
        await source.deleteTicketToken();
        toast('API トークンを Keychain から削除しました');
        return { ok: true };
      } catch (e) {
        return failure(e, 'API トークンを削除できませんでした');
      }
    },

    // ---------- 共通 ----------
    openUrl,
    openSession,
    toast,
  };
  return self;
}

/** サーバーから届くイベント（SSE）の処理。EventSource には AppProvider が繋ぐ */
export function makeEventHandlers(getState: () => AppState, dispatch: (a: Action) => void) {
  const toast = (text: string) => dispatch({ type: 'toast/show', text });
  return {
    /** 作成した Code のセッションが送信されて結びついた → url・連携・状態をまとめて差し替える */
    sessionLinked(session: Session): void {
      if (!getState().sessions.some((s) => s.id === session.id)) return;
      dispatch({ type: 'sessions/upsert', session });
      toast(`「${session.title}」が Claude Desktop のセッションに紐づきました`);
    },
    /** セッションが足された。Claude Desktop で始めたもの（未配属）なら知らせる */
    sessionAdded(session: Session): void {
      const known = getState().sessions.some((s) => s.id === session.id);
      dispatch({ type: 'sessions/upsert', session });
      if (!known && session.departmentId === null) toast(`Claude Desktop の「${session.title}」がやってきました`);
    },
    /** 名前・部署が変わった */
    sessionUpdated(session: Session): void {
      if (getState().sessions.some((s) => s.id === session.id)) dispatch({ type: 'sessions/upsert', session });
    },
    /** 部署の Claude に連携されて未配属から外れた、削除された、または Claude Desktop で消えた（title がある） */
    sessionRemoved(sessionId: string, title?: string): void {
      dispatch({ type: 'sessions/remove', id: sessionId });
      if (title) toast(`「${title}」は Claude Desktop で消えたので、オフィスから外しました`);
    },
    /** まだ読んでいない返答が変わった */
    unread(unread: UnreadMap): void {
      dispatch({ type: 'unread/set', unread });
    },
    /** スケジュールのタスクの最新の回が変わった */
    latestRuns(runs: LatestRuns): void {
      dispatch({ type: 'latestRuns/set', runs });
    },
    /** フックで変わったセッションの状態 */
    sessionStatus(d: { sessionId: string; status: Session['status']; claudeDesktopSessionId?: string }): void {
      const s = getState().sessions.find((x) => x.id === d.sessionId);
      if (!s) return;
      dispatch({
        type: 'session/patch',
        id: s.id,
        patch: { status: d.status, claudeCodeConnected: true, ...(d.claudeDesktopSessionId ? { claudeDesktopSessionId: d.claudeDesktopSessionId } : {}) },
      });
    },
    /** タスクが、別の画面などで変わった */
    taskChanged(task: Task): void {
      if (getState().tasks) dispatch({ type: 'tasks/upsert', task });
    },
    /** タスクの Claude が、手順を書き終えた・作業を終えた */
    taskUpdated(task: Task): void {
      dispatch({ type: 'tasks/upsert', task });
      toast(task.status === 'todo' ? `「${task.title}」の手順ができました` : `「${task.title}」の作業が終わりました。確認してください`);
    },
    /** タスクを Jira に移した（ほかの画面でも） */
    taskMoved(from: string, to: string): void {
      dispatch({ type: 'tasks/moved', from, to });
    },
    /** Jira のチケットを取得した */
    ticketsFetched({ tickets, sync }: TicketList): void {
      dispatch({ type: 'tickets/set', tickets, sync });
    },
  };
}

