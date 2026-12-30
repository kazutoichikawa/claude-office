/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeActions, makeEventHandlers } from './actions';
import { reducer, initialState, type Action, type AppState } from './store';
import { ApiError, type CompanyDataSource } from '../services/dataSource';
import type { Department, Product, Session } from '../domain/types';

const dept = (id: string, name: string): Department => ({ id, name, color: '#fff', col: 0, row: 0, scenarioId: 's', claudeProjectUrl: null });
const sess = (id: string, departmentId: string, title = id): Session => ({ id, title, color: '#000', departmentId, status: 'idle' });
const prod = (id: string, departmentId: string): Product => ({
  id, departmentId, icon: 'x', name: id, description: '', targetRevenue: 0, url: null, docPath: null, costs: [], sales: [],
});

function setup(source: Partial<CompanyDataSource>) {
  let state: AppState = initialState(
    { departments: [dept('d1', '開発')], sessions: [sess('a', 'd1', 'Claude')], products: [prod('p1', 'd1')] },
    false,
  );
  const dispatch = (a: Action) => { state = reducer(state, a); };
  const actions = makeActions(source as CompanyDataSource, () => state, dispatch, false);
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
  const r = await actions.updateProduct('p1', { name: 'x', description: '', targetRevenue: 0, url: null, docPath: null });
  assert.deepEqual(r, { ok: false, error: 'なし' });
  assert.equal(get().products.length, 0);
});

test('suggestName は使われている名前を避ける', () => {
  const { actions } = setup({});
  assert.equal(actions.suggestName('d1'), 'Claude 2');
  assert.equal(actions.suggestName('d2'), 'Claude');
});

test('未紐づけのセッションは、届いたら足され、部署に入れると部署が付く', async () => {
  let state: AppState = initialState({ departments: [dept('d1', '開発')], sessions: [], products: [] }, false);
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

  h.sessionUpdated({ ...lone, id: 'unknown' }); // 知らないセッションは足さない
  assert.equal(state.sessions.length, 1);
  h.sessionRemoved('u');
  assert.equal(state.sessions.length, 0);
});
