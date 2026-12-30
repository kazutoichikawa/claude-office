/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reducer, initialState, type AppState } from '@/app/store';
import type { Department, Product, Session, Task } from '@/domain/types';
import type { FlowRun } from '@/domain/flow';

const dept = (id: string, col: number, row: number): Department => ({
  id, name: id, color: '#fff', col, row, scenarioId: 's', claudeProjectUrl: null,
});
const sess = (id: string, departmentId: string): Session => ({
  id, title: id, color: '#000', departmentId, status: 'idle',
});
const prod = (id: string, departmentId: string): Product => ({
  id, departmentId, icon: 'x', name: id, description: '', targetRevenue: 0, url: null, docPath: null,
  costs: [{ id: 'c1', item: 'a', amount: 1 }],
  sales: [{ id: 's1', item: 'b', amount: 2 }],
});
const run = (sessionId: string, status: FlowRun['status']): FlowRun => ({
  id: 'r', departmentId: 'd1', sessionId, skill: 'k', trigger: 'manual', status, parentRunId: null,
  outputDir: null, resultText: null, error: null, prompt: null, approvalToken: null, deniedCount: 0,
  startedAt: '', finishedAt: null,
});

function base(): AppState {
  return {
    ...initialState({ departments: [dept('d1', 0, 0), dept('d2', 1, 0)], sessions: [sess('a', 'd1'), sess('b', 'd2')], products: [prod('p1', 'd1'), prod('p2', 'd2')] }),
    flowEdges: { d1: [{ from: 'a', to: 'b' }], d2: [] },
    requests: { d1: 'x', d2: 'y' },
    bookshelf: { zoneId: 'd1', anchor: { x: 1, y: 2 } },
  };
}

test('department/remove はその部署の子と bookshelf を消す', () => {
  const s = reducer(base(), { type: 'department/remove', id: 'd1' });
  assert.deepEqual(s.departments.map((d) => d.id), ['d2']);
  assert.deepEqual(s.sessions.map((x) => x.id), ['b']);
  assert.deepEqual(s.products.map((x) => x.id), ['p2']);
  assert.deepEqual(Object.keys(s.flowEdges), ['d2']);
  assert.deepEqual(s.requests, { d2: 'y' });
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

test('flowRun/received は running/waiting で足し succeeded/failed で外す', () => {
  let s = reducer(base(), { type: 'flowRun/received', run: run('a', 'running') });
  assert.deepEqual(s.runningSessions, ['a']);
  s = reducer(s, { type: 'flowRun/received', run: run('b', 'waiting') });
  s = reducer(s, { type: 'flowRun/received', run: run('b', 'running') });
  assert.deepEqual(s.runningSessions, ['a', 'b']);
  s = reducer(s, { type: 'flowRun/received', run: run('a', 'succeeded') });
  assert.deepEqual(s.runningSessions, ['b']);
  s = reducer(s, { type: 'flowRun/received', run: run('b', 'failed') });
  assert.deepEqual(s.runningSessions, []);
  assert.equal(s.lastFlowRun?.status, 'failed');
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
