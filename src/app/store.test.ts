/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reducer, initialState, type AppState } from '@/app/store';
import type { Department, Product, Session, Task } from '@/domain/types';

const dept = (id: string, col: number, row: number): Department => ({
  id, name: id, color: '#fff', col, row, scenarioId: 's', claudeProjectUrl: null,
});
const sess = (id: string, departmentId: string): Session => ({
  id, title: id, color: '#000', departmentId, status: 'idle',
});
const prod = (id: string, departmentId: string): Product => ({
  id, departmentId, icon: 'x', name: id, description: '', targetRevenue: 0, url: null,
  costs: [{ id: 'c1', item: 'a', amount: 1 }],
  sales: [{ id: 's1', item: 'b', amount: 2 }],
});

function base(): AppState {
  return {
    ...initialState({ departments: [dept('d1', 0, 0), dept('d2', 1, 0)], sessions: [sess('a', 'd1'), sess('b', 'd2')], products: [prod('p1', 'd1'), prod('p2', 'd2')], shelfItems: ['d1', 'd2'].map((d) => ({ id: `s-${d}`, departmentId: d, title: d, url: 'https://a.jp' })) }),
    bookshelf: { zoneId: 'd1', anchor: { x: 1, y: 2 } },
  };
}

test('department/remove はその部署の子と bookshelf を消す', () => {
  const s = reducer(base(), { type: 'department/remove', id: 'd1' });
  assert.deepEqual(s.departments.map((d) => d.id), ['d2']);
  assert.deepEqual(s.sessions.map((x) => x.id), ['b']);
  assert.deepEqual(s.products.map((x) => x.id), ['p2']);
  assert.deepEqual(s.shelfItems.map((x) => x.id), ['s-d2']);
  assert.equal(s.bookshelf, null);
});

test('department/remove は別部署の bookshelf を残す', () => {
  const s = reducer(base(), { type: 'department/remove', id: 'd2' });
  assert.equal(s.bookshelf?.zoneId, 'd1');
});

test('departments/set は col → row の順に並べる', () => {
  const s = reducer(base(), { type: 'departments/set', departments: [dept('c', 1, 0), dept('b', 0, 1), dept('a', 0, 0), dept('d', 1, 1)] });
  assert.deepEqual(s.departments.map((d) => d.id), ['a', 'b', 'c', 'd']);
});

test('ledger/upsert と ledger/remove は該当プロダクトの該当台帳だけ変える', () => {
  const s0 = base();
  let s = reducer(s0, { type: 'ledger/upsert', productId: 'p1', ledger: 'costs', row: { id: 'c2', item: 'n', amount: 5 } });
  assert.deepEqual(s.products[0].costs.map((r) => r.id), ['c1', 'c2']);
  assert.equal(s.products[0].sales, s0.products[0].sales);
  assert.equal(s.products[1], s0.products[1]);
  s = reducer(s, { type: 'ledger/upsert', productId: 'p1', ledger: 'costs', row: { id: 'c1', item: 'z', amount: 9 } });
  assert.deepEqual(s.products[0].costs.map((r) => r.item), ['z', 'n']);
  s = reducer(s, { type: 'ledger/remove', productId: 'p1', ledger: 'sales', rowId: 's1' });
  assert.deepEqual(s.products[0].sales, []);
  assert.equal(s.products[0].costs.length, 2);
});

test('dialog/open は returnTo を保持し close で消える。toast は id が増える', () => {
  let s = reducer(base(), { type: 'dialog/open', dialog: { kind: 'productDetail', productId: 'p1' }, returnTo: { productId: 'p1' } });
  assert.equal(s.dialog?.kind, 'productDetail');
  assert.deepEqual(s.returnTo, { productId: 'p1' });
  s = reducer(s, { type: 'dialog/close' });
  assert.equal(s.dialog, null);
  assert.equal(s.returnTo, null);
  s = reducer(s, { type: 'toast/show', text: 'a' });
  assert.ok(s.toast);
  const id1 = s.toast.id;
  s = reducer(s, { type: 'toast/show', text: 'b' });
  assert.equal(s.toast?.id, id1 + 1);
});

test('session/patch は他のフィールドを残して一部だけ書き換える', () => {
  const start = reducer(base(), { type: 'sessions/upsert', session: { ...sess('a', 'd1'), status: 'processing', claudeCodeConnected: true } });
  const s = reducer(start, { type: 'session/patch', id: 'a', patch: { title: '新しい名前' } });
  const a = s.sessions.find((x) => x.id === 'a');
  assert.ok(a);
  assert.equal(a.title, '新しい名前');
  assert.equal(a.status, 'processing');
  assert.equal(a.claudeCodeConnected, true);
  assert.equal(reducer(start, { type: 'session/patch', id: 'zzz', patch: { title: 'x' } }).sessions.length, start.sessions.length);
});

test('部署や Claude が消えても、タスクは担当なしで残る', () => {
  const task: Task = {
  id: 't', title: '見積もり', kind: 'build', status: 'todo', startDate: null, endDate: null, refUrl: '', meeting: '', minutes: null, steps: '', files: [], stepsState: 'ready', sessionId: 'a',
  };
  const s = reducer(base(), { type: 'tasks/set', tasks: [task, { ...task, id: 'u', sessionId: 'b' }] });
  const where = (x: AppState) => x.tasks?.map((t) => t.sessionId);
  assert.deepEqual(where(reducer(s, { type: 'department/remove', id: 'd1' })), [null, 'b']);
  assert.deepEqual(where(reducer(s, { type: 'sessions/remove', id: 'a' })), [null, 'b']);
});

test('tasks/moved は、代わりのチケットが届いたときに、元のタスクと一度に入れ替える', () => {
  const t = (id: string, ticket?: Task['ticket']): Task => ({
    id, title: id, kind: 'research', status: 'todo', startDate: null, endDate: null, sessionId: null, refUrl: '', meeting: '', minutes: null, steps: '', files: [], stepsState: 'none', ...(ticket ? { ticket } : {}),
  });
  const jira = t('link-1', { key: 'ABC-1' } as Task['ticket']);
  const ids = (s: AppState) => s.tasks?.map((x) => x.id);
  const start: AppState = { ...initialState({ departments: [], sessions: [], products: [], shelfItems: [] }), tasks: [t('a'), t('b')] };
  const moved = reducer(start, { type: 'tasks/moved', from: 'a', to: 'link-1' });
  assert.deepEqual(ids(moved), ['a', 'b']);
  const sync = { spaces: [], syncedAt: null, error: null } as unknown as NonNullable<AppState['ticketSync']>;
  assert.deepEqual(ids(reducer(moved, { type: 'tickets/set', tickets: [jira], sync })), ['b', 'link-1']);
  // 画面の返事が先でも後でも同じ
  assert.deepEqual(ids(reducer(moved, { type: 'tasks/upsert', task: jira })), ['b', 'link-1']);
  assert.deepEqual(ids(reducer({ ...start, tasks: [t('a'), jira] }, { type: 'tasks/moved', from: 'a', to: 'link-1' })), ['link-1']);
});
