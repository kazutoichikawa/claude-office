/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { petItems } from '@/domain/petItems';
import type { Session, SessionStatus } from '@/domain/types';

const code = (id: string, status: SessionStatus): Session =>
  ({ id, title: id, color: '#fff', departmentId: null, status, url: `https://claude.ai/code/${id}`, claudeCodeConnected: true });

test('petItems は、対応が要るものを急ぐ順に、そのあと未読を新しい順に、1セッション1つで返す', () => {
  const sessions = [code('old', 'idle'), code('ask', 'awaiting_input'), code('new', 'idle'), code('ok', 'awaiting_approval'), code('busy', 'processing')];
  const items = petItems(sessions, { old: { at: 1 }, new: { at: 2 }, ok: { at: 3 }, gone: { at: 4 } });
  assert.deepEqual(items.map((i) => [i.sessionId, i.kind, i.emoji]), [
    ['ok', 'action', '🙋'],
    ['ask', 'action', '❓'],
    ['new', 'unread', null],
    ['old', 'unread', null],
  ]);
  assert.deepEqual(petItems([code('busy', 'processing')], {}), []);
});

test('petItems は、開くものが無い未紐づけのセッションも url なしで返す', () => {
  const { url: _url, claudeCodeConnected: _c, ...lone } = code('lone', 'idle');
  assert.deepEqual(petItems([lone], {}).map((i) => [i.emoji, i.url]), [['❗', null]]);
});

test('petItems は、エピックの担当が未紐づけでも ❗ を出さず、承認待ちなどは出す', () => {
  const { url: _url, claudeCodeConnected: _c, ...lone } = code('lone', 'idle');
  const items = petItems([lone, code('ask', 'awaiting_input')], {}, new Set(['lone', 'ask']));
  assert.deepEqual(items.map((i) => [i.sessionId, i.emoji]), [['ask', '❓']]);
});
