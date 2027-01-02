/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeActions, makeEventHandlers } from '@/app/actions';
import { agentIdOf } from '@/app/ids';
import { reducer, initialState, type Action, type AppState } from '@/app/store';
import { ApiError, type CompanyDataSource } from '@/services/dataSource';
import type { Department, Product, Session, Task } from '@/domain/types';

const dept = (id: string, name: string): Department => ({ id, name, color: '#fff', col: 0, row: 0, scenarioId: 's', claudeProjectUrl: null });
const sess = (id: string, departmentId: string, title = id): Session => ({ id, title, color: '#000', departmentId, status: 'idle' });
const prod = (id: string, departmentId: string): Product => ({
  id, departmentId, icon: 'x', name: id, description: '', targetRevenue: 0, url: null, costs: [], sales: [],
});

function setup(source: Partial<CompanyDataSource>) {
  let state: AppState = initialState(
    { departments: [dept('d1', '開発')], sessions: [sess('a', 'd1', 'Claude')], products: [prod('p1', 'd1')], shelfItems: [{ id: 's1', departmentId: 'd1', title: '議事録', url: 'https://a.jp' }] });
  const dispatch = (a: Action) => { state = reducer(state, a); };
  const noTickets: Partial<CompanyDataSource> = { getTickets: async () => ({ tickets: [], sync: { spaces: [], syncedAt: null, error: null } }) };
  const actions = makeActions({ ...noTickets, ...source } as CompanyDataSource, () => state, dispatch, false);
  return { actions, get: () => state };
}

test('deleteDepartment は部署と配下を外してトーストする', async () => {
  const { actions, get } = setup({ deleteDepartment: async () => {} });
  assert.deepEqual(await actions.deleteDepartment('d1'), { ok: true });
  assert.equal(get().departments.length, 0);
  assert.equal(get().sessions.length, 0);
  assert.equal(get().toast?.text, '部署「開発」を削除しました');
});

test('updateProduct は 404 でプロダクトを外してエラーを返す', async () => {
  const { actions, get } = setup({ updateProduct: async () => { throw new ApiError('なし', 404); } });
  const r = await actions.updateProduct('p1', { name: 'x', description: '', targetRevenue: 0, url: null });
  assert.deepEqual(r, { ok: false, error: 'なし' });
  assert.equal(get().products.length, 0);
});

test('saveShelfItem は、id が無ければ足し、あれば書き換える', async () => {
  const { actions, get } = setup({
    createShelfItem: async (departmentId, input) => ({ id: 's2', departmentId, ...input }),
    updateShelfItem: async (id, input) => ({ id, departmentId: 'd1', ...input }),
  });
  assert.deepEqual(await actions.saveShelfItem('d1', { title: '設計', url: 'https://b.jp' }), { ok: true, id: 's2' });
  assert.deepEqual(await actions.saveShelfItem('d1', { title: '議事録2', url: 'https://a.jp' }, 's1'), { ok: true, id: 's1' });
  assert.deepEqual(get().shelfItems.map((i) => i.title), ['議事録2', '設計']);
});

test('deleteShelfItem は、先に消されていても外し、ほかの失敗では残す', async () => {
  const gone = setup({ deleteShelfItem: async () => { throw new ApiError('なし', 404); } });
  assert.deepEqual(await gone.actions.deleteShelfItem('s1'), { ok: true });
  assert.equal(gone.get().shelfItems.length, 0);
  const bad = setup({ deleteShelfItem: async () => { throw new ApiError('だめ', 500); } });
  assert.deepEqual(await bad.actions.deleteShelfItem('s1'), { ok: false, error: 'だめ' });
  assert.equal(bad.get().shelfItems.length, 1);
});

test('suggestName は使われている名前を避ける', () => {
  const { actions } = setup({});
  assert.equal(actions.suggestName('d1'), 'Claude 2');
  assert.equal(actions.suggestName('d2'), 'Claude');
});

test('未配属のセッションは、届いたら足され、部署に入れると部署が付く', async () => {
  let state: AppState = initialState({ departments: [dept('d1', '開発')], sessions: [], products: [], shelfItems: [] });
  const dispatch = (a: Action) => { state = reducer(state, a); };
  const h = makeEventHandlers(() => state, dispatch);
  const lone: Session = { ...sess('u', 'd1', '新しい仕事'), departmentId: null };
  h.sessionAdded(lone);
  assert.equal(state.sessions[0].departmentId, null);
  assert.match(state.toast?.text ?? '', /新しい仕事/);

  const source: Partial<CompanyDataSource> = { assignDepartment: async (_id, departmentId) => ({ ...lone, departmentId }) };
  const actions = makeActions(source as CompanyDataSource, () => state, dispatch, false);
  assert.deepEqual(await actions.assignDepartment('claude:u', 'd1'), { ok: true });
  assert.equal(state.sessions[0].departmentId, 'd1');

  assert.deepEqual(await actions.assignDepartment('claude:u', null), { ok: true });
  assert.equal(state.sessions[0].departmentId, null);
  assert.match(state.toast?.text ?? '', /部署から外しました$/);

  h.sessionUpdated({ ...lone, id: 'unknown' }); // 知らないセッションは足さない
  assert.equal(state.sessions.length, 1);
  h.sessionRemoved('u');
  assert.equal(state.sessions.length, 0);
});

test('addSession は、通知が先に届いても1人だけ足し、目印とリンクは覚えない', async () => {
  const created = sess('n', 'd1', '新人');
  const { actions, get } = setup({
    createSession: async () => {
      makeEventHandlers(get, (a) => { Object.assign(get(), reducer(get(), a)); }).sessionAdded(created);
      return { ...created, linkToken: 'abcd1234', openUrl: 'claude://code/new?q=x' };
    },
  });
  assert.deepEqual(await actions.addSession('d1', '新人', 'code'), { ok: true, agentId: agentIdOf('n'), openUrl: 'claude://code/new?q=x' });
  assert.deepEqual(get().sessions.filter((s) => s.id === 'n'), [created]);
  assert.equal(get().toast?.text, '開発に「新人」が着席しました');
});

test('sessionAdded は、未配属で来たときだけ「やってきました」と知らせる', () => {
  let state: AppState = initialState({ departments: [dept('d1', '開発')], sessions: [], products: [], shelfItems: [] });
  const h = makeEventHandlers(() => state, (a) => { state = reducer(state, a); });
  const told = () => state.toast?.text ?? '';
  h.sessionAdded(sess('a', 'd1', '着席'));
  assert.equal(state.sessions.length, 1);
  assert.equal(told(), '');
  h.sessionAdded({ ...sess('u', 'd1', '散歩'), departmentId: null });
  assert.match(told(), /「散歩」がやってきました/);
});

test('updateTask は、先に画面を変え、保存できなければ変えた項目だけを元に戻す', async () => {
  const task: Task = {
  id: 't', title: '見積もり', kind: 'build', status: 'todo', startDate: null, endDate: null, refUrl: '', meeting: '', minutes: null, steps: '', files: [], stepsState: 'ready', sessionId: 'a',
  };
  let fail = (_e: Error) => {};
  const { actions, get } = setup({
    getTasks: async () => [task],
    updateTask: (_id, patch) => (patch.status ? new Promise((_ok, no) => { fail = no; }) : Promise.resolve({ ...task, ...patch })),
  });
  await actions.loadTasks();
  const saving = actions.updateTask('t', { status: 'done' });
  assert.equal(get().tasks?.[0].status, 'done');
  await actions.updateTask('t', { title: '見積もり2' });
  fail(new Error('保存できません'));
  assert.deepEqual(await saving, { ok: false, error: '保存できません' });
  assert.deepEqual(get().tasks, [{ ...task, title: '見積もり2' }]);
});

test('runTask は、つながっているセッションなら指示をコピーして開き、いなければ発行された下書きを開く', async () => {
  const task: Task = {
    id: 't', title: '見積もり', kind: 'build', status: 'todo', startDate: null, endDate: null, refUrl: '', meeting: '', minutes: null, steps: '1. 直す', files: [], stepsState: 'none', sessionId: 'a',
  };
  const opened: string[] = [];
  const copied: string[] = [];
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { location: { set href(url: string) { opened.push(url); } } } });
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (s: string) => void copied.push(s) } });
  const linked: Session = { ...sess('a', 'd1', 'Claude'), url: 'https://claude.ai/code/session_1' };
  const { actions, get } = setup({
    getTasks: async () => [task],
    linkSessionUrl: async () => linked,
    markRead: async () => {},
    startTask: async () => ({ task: { ...task, stepsState: 'asked' }, session: linked, openUrl: 'claude://code/new?q=x' }),
  });
  await actions.loadTasks();
  assert.deepEqual(await actions.runTask('t'), { ok: true }); // まだ送信していないセッション → 下書き
  assert.deepEqual([opened, copied], [['claude://code/new?q=x'], []]);
  assert.equal(get().tasks?.[0].stepsState, 'asked');

  // セッションが紐づいていないあいだの「作業確認」は、手順の作成からやり直す
  const jobs: string[] = [];
  const waiting = setup({
    getTasks: async () => [{ ...task, status: 'doing', stepsState: 'ready' }],
    startTask: async (_id, job) => {
      jobs.push(job);
      return { task: { ...task, stepsState: 'asked' }, session: sess('a', 'd1', 'Claude'), openUrl: 'claude://code/new?q=steps' };
    },
  });
  await waiting.actions.loadTasks();
  assert.deepEqual(await waiting.actions.runTask('t'), { ok: true });
  assert.deepEqual([jobs, opened.pop(), copied], [['steps'], 'claude://code/new?q=steps', []]);
  assert.equal(waiting.get().tasks?.[0].status, 'todo');

  await actions.loadTasks(); // 頼む前に戻す
  await actions.runTask('t'); // 発行の結果で URL が付いた → コピーして開く
  assert.match(copied[0], /1\. 直す/);
  assert.equal(opened[1], 'claude://claude.ai/code/session_1');
  await actions.runTask('t'); // 作業確認 → 開くだけ
  assert.equal(copied.length, 1);
  assert.equal(opened.length, 3);
});

test('moveOnFactory は、その Claude のいちばん進んでいるタスクのステータスを変える', async () => {
  const base = { startDate: null, endDate: null, refUrl: '', meeting: '', minutes: null, steps: '', sessionId: 'a', kind: 'build' } as const;
  const tasks: Task[] = [
    { ...base, files: [], stepsState: 'ready', id: 't1', title: '下書き', status: 'todo' },
    { ...base, files: [], stepsState: 'ready', id: 't2', title: '見積もり', status: 'review' },
  ];
  const sent: unknown[] = [];
  const { actions, get } = setup({ getTasks: async () => tasks, updateTask: async (id, patch) => { sent.push([id, patch]); return tasks[1]; } });
  await actions.loadTasks();
  assert.deepEqual(await actions.moveOnFactory('claude:a', 'done'), { ok: true });
  assert.deepEqual(sent, [['t2', { status: 'done' }]]);
  assert.equal(get().tasks?.find((t) => t.id === 't2')?.status, 'done');
  assert.equal((await actions.moveOnFactory('claude:none', 'done')).ok, false);
});

test('createTask は、参照資料を続けて送り、送れなかったものだけを知らせてタスクは残す', async () => {
  const task: Task = {
    id: 't', title: '見積もり', kind: 'build', status: 'todo', startDate: null, endDate: null, refUrl: '', meeting: '', minutes: null, steps: '', files: [], stepsState: 'ready', sessionId: null,
  };
  const { actions, get } = setup({
    getTasks: async () => [],
    createTask: async () => task,
    addTaskFile: async (_id, file) => {
      if (file.name === 'b.txt') throw new Error('途中で切れました');
      return { id: file.name, name: file.name, size: file.size, path: `/x/${file.name}` };
    },
    deleteTaskFile: async () => {},
  });
  await actions.loadTasks();
  const { files: _files, id: _id, ...input } = task;
  const res = await actions.createTask(input, ['a.txt', 'b.txt', 'c.exe'].map((name) => new File(['x'], name)));
  assert.ok(res.ok && res.taskId === 't');
  assert.match(res.fileError, /「b\.txt」：途中で切れました\n「c\.exe」：対応していない形式/);
  assert.deepEqual(get().tasks?.[0].files.map((f) => f.name), ['a.txt']);
  assert.deepEqual(await actions.deleteTaskFile('t', 'a.txt'), { ok: true });
  assert.deepEqual(get().tasks?.[0].files, []);
});

test('チケットは、タスクと混ぜて持ち、変更・削除は Jira の口に送る', async () => {
  const base = { startDate: null, endDate: null, refUrl: '', meeting: '', minutes: null, steps: '', files: [], stepsState: 'ready', kind: 'build' } satisfies Partial<Task>;
  const task: Task = { ...base, id: 't1', title: 'タスク', status: 'todo', sessionId: null };
  const ticket: Task = { ...base, id: 'k1', title: 'チケット', status: 'doing', sessionId: 'a', ticket: { key: 'ABC-1', url: 'https://x.atlassian.net/browse/ABC-1', statusName: '進行中', loaded: true, hasStartDate: true, level: 'task', parent: null } };
  const sync = { spaces: [{ id: 'c1', key: 'ABC', siteUrl: 'https://x.atlassian.net' }], syncedAt: 1, error: null };
  const sent: string[] = [];
  let down = false;
  const { actions, get } = setup({
    getTasks: async () => [task],
    getTickets: async () => { if (down) throw new Error('x'); return { tickets: [ticket], sync }; },
    updateTicket: async (id, patch) => { sent.push(`patch ${id} ${JSON.stringify(patch)}`); return { ticket: { ...ticket, title: 'Jira の返事' }, startSkipped: false }; },
    moveTicket: async (id, moveId) => { sent.push(`move ${id} ${moveId}`); return { ticket: null }; },
    deleteTicket: async (id, subtaskIds) => void sent.push(`delete ${id} ${subtaskIds?.join()}`),
  });
  await actions.loadTasks();
  assert.deepEqual(get().tasks?.map((t) => t.id), ['t1', 'k1']);
  down = true;
  await actions.loadTasks();
  assert.deepEqual(get().tasks?.map((t) => t.id), ['t1', 'k1'], '取得できなければ、前のチケットを残す');

  await actions.updateTask('k1', { title: '新しい件名' });
  assert.equal(get().tasks?.find((t) => t.id === 'k1')?.title, 'Jira の返事');
  // 工場で落としても、すぐには変えず、Jira のステータスを選んでもらう
  assert.equal((await actions.moveOnFactory('claude:a', 'done')).ok, false);
  assert.deepEqual(get().dialog, { kind: 'moveTicket', taskId: 'k1' });
  await actions.moveTicket('k1', { id: '41', name: '完了へ', to: 'done', toName: '完了', needs: [] });
  assert.deepEqual(get().tasks?.map((t) => t.id), ['t1'], '完了したら一覧から外れる');
  assert.deepEqual(sent, ['patch k1 {"title":"新しい件名"}', 'move k1 41']);

  down = false;
  await actions.loadTasks();
  assert.deepEqual(await actions.deleteTask('k1', ['7', '8']), { ok: true });
  assert.equal(sent.at(-1), 'delete k1 7,8', '確認したサブタスクを添えて消す');
});

test('reorderSessions は、すぐに並びを変え、保存できなければ元に戻す', async () => {
  const sent: string[][] = [];
  const ok = setup({ reorderSessions: async (ids) => { sent.push(ids); return []; } });
  assert.equal(await ok.actions.reorderSessions(['a']), true);
  assert.deepEqual([sent, ok.get().sessions[0].sortOrder], [[['a']], 0]);
  const ng = setup({ reorderSessions: async () => { throw new Error('だめ'); } });
  assert.equal(await ng.actions.reorderSessions(['a']), false);
  assert.deepEqual([ng.get().sessions[0].sortOrder, ng.get().toast?.text], [undefined, 'だめ']);
});
