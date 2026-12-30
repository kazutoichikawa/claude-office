/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { goneIds, listsFromCache } from '@/domain/desktopRemoved';

const list = (key: string, items: Record<string, number>, complete = true) => ({ key, items, complete });

test('goneIds は、同じ一覧からいなくなったものだけを返す', () => {
  const seen = { a: { key: 'k', at: 5 }, b: { key: 'k', at: 5 } };
  assert.deepEqual(goneIds(seen, [list('k', { a: 5 })]), ['b']);
  assert.deepEqual(goneIds(seen, [list('k', { a: 5 }), list('other', { b: 5 })]), []); // 別の一覧へ移った
});

test('goneIds は、一覧が空・無い・別のアカウントのときは判断しない', () => {
  const seen = { a: { key: 'k', at: 5 } };
  assert.deepEqual(goneIds(seen, []), []);
  assert.deepEqual(goneIds(seen, [list('k', {})]), []);
  assert.deepEqual(goneIds(seen, [list('another-org', { z: 9 })]), []);
});

test('goneIds は、続きのある一覧から古くて押し出されたものを数えない', () => {
  const seen = { old: { key: 'k', at: 1 }, recent: { key: 'k', at: 8 } };
  assert.deepEqual(goneIds(seen, [list('k', { x: 9, y: 5 }, false)]), ['recent']);
});

test('listsFromCache は全件かどうかを読み、クラウドの Code の一覧を使わず、スター付きを先に並べる', () => {
  const org = { orgUuid: 'o' };
  const lists = listsFromCache([
    { queryKey: ['chat_conversation_list', org, 'infinite', {}], state: { data: { pages: [{ has_more: true, data: [] }, { has_more: false, data: [{ uuid: 'u1', updated_at: '1970-01-01T00:00:01Z' }] }] } } },
    { queryKey: ['chat_conversation_list', org, { starred: true }], state: { data: { has_more: false, data: [{ uuid: 'u2' }] } } },
    { queryKey: ['sessions_api_list_sessions', org, { statuses: ['active'] }], state: { data: { has_more: false, data: [{ id: 'session_1' }] } } },
    { queryKey: ['cowork-remote-sessions', 'o', true], state: { data: [{ sessionId: 'cse_01A', lastActivityAt: 7, isArchived: true }] } },
    { queryKey: ['current_account'], state: { data: {} } },
  ]);
  assert.deepEqual(lists.map((l) => [l.items, l.complete]), [[{ u2: 0 }, true], [{ u1: 1000 }, true], [{ '01A': 7 }, false]]);
});
