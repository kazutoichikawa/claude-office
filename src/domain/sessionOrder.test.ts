import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inSessionOrder, movedTo, validateSessionOrder } from '@/domain/sessionOrder';

test('inSessionOrder は、並び替えたものを先に、残りは元の順のまま続ける', () => {
  const list = [{ id: 'new1' }, { id: 'b', at: 1 }, { id: 'new2' }, { id: 'a', at: 0 }] as { id: string; at?: number }[];
  assert.deepEqual(inSessionOrder(list, (x) => x.at).map((x) => x.id), ['a', 'b', 'new1', 'new2']);
});

test('movedTo は、前か後ろに差し込み、位置が変わらなければ null', () => {
  const ids = ['a', 'b', 'c'];
  assert.deepEqual(movedTo(ids, 'a', 'c', true), ['b', 'c', 'a']);
  assert.deepEqual(movedTo(ids, 'c', 'a', false), ['c', 'a', 'b']);
  assert.equal(movedTo(ids, 'a', 'b', false), null);
  assert.equal(movedTo(ids, 'a', 'a', true), null);
  assert.equal(movedTo(ids, 'x', 'a', true), null);
});

test('validateSessionOrder は、重複・知らない ID・別の部署の混ざったものを断る', () => {
  const sessions = [{ id: 'a', departmentId: 'd' }, { id: 'b', departmentId: 'd' }, { id: 'c', departmentId: null }];
  assert.deepEqual(validateSessionOrder(['b', 'a'], sessions), { ok: true, value: ['b', 'a'] });
  assert.ok(validateSessionOrder(['c'], sessions).ok);
  for (const raw of [null, [], ['a', 'a'], ['a', 'x'], ['a', 'c'], [1]]) assert.equal(validateSessionOrder(raw, sessions).ok, false);
});
