/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { idFromUrl, itemsFromCache, missingItems, openedItem, type DesktopItem } from '@/domain/desktopSync';

const NOW = Date.parse('2026-12-30T00:00:00Z');
const UUID = '11111111-2222-3333-4444-555555555555';
const q = (name: string, data: unknown) => ({ queryKey: [name, {}], state: { data } });

test('itemsFromCache は種類ごとに URL を作り、アーカイブ・一時・タスクの実行分を外す', () => {
  const items = itemsFromCache([
    q('chat_conversation_list', { pages: [{ data: [
      { uuid: UUID, name: '旅行', created_at: '2026-12-29T00:00:00Z' },
      { uuid: UUID.replace('1', '9'), name: '古い', is_archived: true },
      { uuid: UUID.replace('1', '8'), name: '一時', is_temporary: true },
      { uuid: '../evil', name: 'x' },
    ] }] }),
    q('cowork-remote-sessions', [
      { sessionId: 'cse_01A', title: '資料', createdAt: NOW },
      { sessionId: 'cse_01B', title: '自動', createdAt: NOW, scheduledTaskId: 'trig_01T' },
    ]),
    q('saved-scheduled-tasks', [{ id: 'trig_01T', displayName: '毎朝' }, { id: 'trig_01U', endedReason: 'done' }]),
    q('sessions_api_list_sessions', { pages: [{ data: [{ id: 'session_01C', title: '修正', created_at: '2026-12-29T00:00:00Z' }] }] }),
    q('current_account', { account: { uuid: UUID } }),
    { queryKey: undefined },
  ]);
  assert.deepEqual(items.map((i) => [i.title, i.kind, i.url]), [
    ['旅行', 'chat', `https://claude.ai/chat/${UUID}`],
    ['資料', 'cowork', 'https://claude.ai/cowork/cse_01A'],
    ['毎朝', null, 'https://claude.ai/scheduled-task/trig_01T'],
    ['修正', 'code', 'https://claude.ai/code/session_01C'],
  ]);
});

test('missingItems は、いるもの・削除したもの・古いものを外す', () => {
  const item = (id: string, days: number | null): DesktopItem => ({ id, title: id, url: '', kind: 'chat', activeAt: days === null ? null : NOW - days * 86_400_000 });
  const items = [item('session_01A', 1), item('cse_01B', 1), item('trig_01C', null), item('cse_01D', 8), item('cse_01E', 6), { ...item('local_x', 1), code: { claudeCodeSessionId: 'cc-1', cwd: null } }];
  const known = { urls: ['https://claude.ai/code/cse_01A'], ids: ['cc-1'], dismissed: ['session_01B'] };
  assert.deepEqual(missingItems(items, known, NOW).map((i) => i.id), ['trig_01C', 'cse_01E']);
});

test('idFromUrl は URL の中の ID を取り出す', () => {
  assert.equal(idFromUrl(`https://claude.ai/chat/${UUID}`), UUID);
  assert.equal(idFromUrl('https://claude.ai/scheduled-task/trig_01T'), 'trig_01T');
  assert.equal(idFromUrl('claude://code/continue?session=local_ab-1'), 'local_ab-1');
  assert.equal(idFromUrl('https://claude.ai/new'), null);
});

test('openedItem は、開いたあとに始まった会話を、直前に開いた Claude のものとして選ぶ', () => {
  const chat = (id: string, at: number, kind: 'chat' | 'cowork' = 'chat'): DesktopItem => ({ id, title: id, url: `https://claude.ai/chat/${id}`, kind, activeAt: NOW, createdAt: NOW + at });
  const opened = [{ token: 'aaaaaaaa', kind: 'chat' as const, at: NOW }, { token: 'bbbbbbbb', kind: 'chat' as const, at: NOW + 60_000 }];
  const pick = (token: string, items: DesktopItem[], taken: string[] = []) => {
    const r = openedItem(items, { token, opened, taken });
    return r && r !== 'ambiguous' ? r.id : r;
  };
  const items = [chat('id-0', -60_000), chat('id-1', 20_000), chat('id-2', 90_000), chat('id-3', 20_000, 'cowork')];
  assert.equal(pick('aaaaaaaa', items), 'id-1');
  assert.equal(pick('bbbbbbbb', items), 'id-2');
  assert.equal(pick('aaaaaaaa', [items[0], items[3]]), null);
  assert.equal(pick('aaaaaaaa', [items[1], chat('id-4', 30_000)]), 'ambiguous');
  assert.equal(pick('aaaaaaaa', [items[1], chat('id-4', 30_000)], ['https://claude.ai/chat/id-4']), 'id-1');
});

test('openedItem は、スケジュールを待つ Claude に、できたスケジュールだけを渡す（頼んだ Cowork の会話は渡さない）', () => {
  const opened = [{ token: 'cccccccc', kind: 'cowork' as const, at: 10_000 }, { token: 'ssssssss', kind: 'scheduler' as const, at: 50_000 }];
  const talk: DesktopItem = { id: 'cse_01T', title: '', url: 'https://claude.ai/cowork/cse_01T', kind: 'cowork', activeAt: 60_000, createdAt: 60_000 };
  const made = (id: string, createdAt: number): DesktopItem => ({ id, title: '', url: `https://claude.ai/scheduled-task/${id}`, kind: null, activeAt: null, createdAt });
  const pick = (token: string, items: DesktopItem[]) => openedItem(items, { token, opened, taken: [] });
  assert.equal(pick('ssssssss', [talk, made('trig_01Old', 1_000)]), null);
  assert.equal(pick('cccccccc', [talk]), null);
  assert.deepEqual(pick('ssssssss', [talk, made('trig_01Old', 1_000), made('trig_01New', 90_000)]), made('trig_01New', 90_000));
});
