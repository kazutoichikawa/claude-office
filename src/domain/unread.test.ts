/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newestUnread, unreadOf, updatesFromCache } from '@/domain/unread';

const CHAT = '11111111-2222-3333-4444-555555555555';
const q = (name: string, data: unknown) => ({ queryKey: [name], state: { data } });

test('updatesFromCache は、見た時刻・未読フラグから返答を取り出す', () => {
  const chat = (uuid: string, read: string | undefined) => ({ uuid, last_settled_at: '2026-12-30T00:00:10Z', last_read_at: read });
  const ups = updatesFromCache([
    q('chat_conversation_list', { pages: [{ data: [chat(CHAT, '2026-12-30T00:00:00Z'), chat('no-read-time', undefined)] }] }),
    q('cowork-remote-sessions', [
      { sessionId: 'cse_01A', lastActivityAt: 100, unread: true },
      { sessionId: 'cse_01B', lastActivityAt: 100, unread: true, isRunning: true },
      { sessionId: 'cse_01C', lastActivityAt: 200, unread: true, scheduledTaskId: 'trig_01T' },
      { sessionId: 'cse_01D', lastActivityAt: 300, unread: false },
    ]),
  ]);
  assert.deepEqual(ups.filter((u) => u.at > u.readAt).map((u) => [u.id, u.url]), [
    [CHAT, undefined],
    ['cse_01A', undefined],
    ['trig_01T', 'https://claude.ai/cowork/cse_01C'],
  ]);
});

test('unreadOf は、このアプリで読んだあとの返答だけを、新しい順に並べられる形で返す', () => {
  const sessions = [
    { id: 'a', url: `https://claude.ai/chat/${CHAT}` },
    { id: 'b', url: 'https://claude.ai/code/session_01B' },
    { id: 'c', claudeDesktopSessionId: 'local_c' },
    { id: 'd', url: 'https://claude.ai/scheduled-task/trig_01T' },
  ];
  const up = (id: string, at: number, readAt = 0, url?: string) => ({ id, at, readAt, ...(url ? { url } : {}) });
  const unread = unreadOf(
    sessions,
    [up(CHAT, 10), up('cse_01B', 30), up('local_c', 20, 25), up('trig_01T', 5, 0, 'old'), up('trig_01T', 8, 0, 'new'), up('cse_unknown', 99)],
    { a: 10 },
  );
  assert.deepEqual(unread, { b: { at: 30 }, d: { at: 8, url: 'new' } });
  assert.deepEqual(newestUnread(unread), ['b', 'd']);
  assert.ok(unreadOf(sessions, [up(CHAT, 11)], { a: 10 }).a);
});
