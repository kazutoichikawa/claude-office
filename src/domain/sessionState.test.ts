/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  attentionOf,
  autoSessionTitle,
  claudeCodeOpenUrl,
  createLinkToken,
  desktopOpenUrl,
  findLinkToken,
  hookCandidates,
  isDesktopSessionId,
  linkMarker,
  newSessionOpenUrl,
  sessionKindOf,
  sessionOpenUrl,
} from './sessionState';

test('hookCandidates groups recent hooks by Claude Code session, newest first', () => {
  const logs = [
    { at: '2026-11-21T02:00:03Z', event: 'PreToolUse', sessionId: 'aaa', cwd: '/p/a', status: 'processing' as const, matched: null },
    { at: '2026-11-21T02:00:02Z', event: 'Stop', sessionId: 'bbb', cwd: '/p/b', status: 'idle' as const, matched: 'app-1' },
    { at: '2026-11-21T02:00:01Z', event: 'UserPromptSubmit', sessionId: 'aaa', cwd: '/p/a', status: 'processing' as const, matched: null },
    { at: '2026-11-21T02:00:00Z', event: 'Notification', sessionId: 'ccc', cwd: '/p/c', status: null, matched: null },
    { at: '2026-11-21T01:59:00Z', event: 'x', sessionId: 42, cwd: undefined, status: null, matched: null },
  ];
  assert.deepEqual(hookCandidates(logs), [
    { claudeCodeSessionId: 'aaa', cwd: '/p/a', lastEvent: 'PreToolUse', lastAt: '2026-11-21T02:00:03Z', status: 'processing', linkedTo: null },
    { claudeCodeSessionId: 'bbb', cwd: '/p/b', lastEvent: 'Stop', lastAt: '2026-11-21T02:00:02Z', status: 'idle', linkedTo: 'app-1' },
    { claudeCodeSessionId: 'ccc', cwd: '/p/c', lastEvent: 'Notification', lastAt: '2026-11-21T02:00:00Z', status: null, linkedTo: null },
  ]);
});

test('hookCandidates uses the latest known status even if the newest hook had none', () => {
  const logs = [
    { at: '2026-11-21T02:00:02Z', event: 'Notification', sessionId: 'aaa', cwd: '/p', status: null, matched: null },
    { at: '2026-11-21T02:00:01Z', event: 'PermissionRequest', sessionId: 'aaa', cwd: '/p', status: 'awaiting_approval' as const, matched: null },
  ];
  assert.equal(hookCandidates(logs)[0].status, 'awaiting_approval');
});

test('claudeCodeOpenUrl opens the Desktop session when known, otherwise imports the CLI session', () => {
  assert.equal(
    claudeCodeOpenUrl({ claudeCodeSessionId: 'aaa-111', claudeDesktopSessionId: 'local_abc-123' }),
    'claude://code/continue?session=local_abc-123',
  );
  assert.equal(claudeCodeOpenUrl({ claudeCodeSessionId: 'aaa-111' }), 'claude://resume?session=aaa-111');
  assert.equal(claudeCodeOpenUrl({}), null);
  assert.equal(claudeCodeOpenUrl(undefined), null);
});

test('isDesktopSessionId accepts only local_ ids', () => {
  assert.equal(isDesktopSessionId('local_2e1049d8-f647-42dc'), true);
  assert.equal(isDesktopSessionId('ed7208b7-8743-4898'), false);
  assert.equal(isDesktopSessionId('local_bad id'), false);
  assert.equal(isDesktopSessionId(undefined), false);
});

test('hookCandidates keeps the Desktop session id from any hook of that session', () => {
  const list = hookCandidates([
    { at: '2026-11-21T02:00:03Z', event: 'PreToolUse', sessionId: 'aaa', status: 'processing', matched: null },
    { at: '2026-11-21T02:00:01Z', event: 'SessionStart', sessionId: 'aaa', hostSessionId: 'local_x1', status: 'idle', matched: null },
  ]);
  assert.equal(list.length, 1);
  assert.equal(list[0].hostSessionId, 'local_x1');
});

test('linkMarker and findLinkToken round-trip; other text is ignored', () => {
  const token = createLinkToken();
  assert.match(token, /^[a-z0-9]{8}$/);
  assert.equal(findLinkToken(`作業します\n\n${linkMarker(token)}`), token);
  assert.equal(findLinkToken('[claude-company:ab]'), null);
  assert.equal(findLinkToken('no marker'), null);
  assert.equal(findLinkToken(undefined), null);
});

test('newSessionOpenUrl builds the Desktop deep link for each kind', () => {
  const code = new URL(newSessionOpenUrl('code', { department: '企画部', name: 'Claude 2', token: 'abcd1234' }));
  assert.equal(`${code.protocol}//${code.host}${code.pathname}`, 'claude://code/new');
  assert.match(code.searchParams.get('q') ?? '', /企画部の「Claude 2」/);
  assert.match(code.searchParams.get('q') ?? '', /\[claude-company:abcd1234\]$/);

  const chat = new URL(newSessionOpenUrl('chat', { department: '企画部', name: 'A' }));
  assert.equal(`${chat.protocol}//${chat.host}${chat.pathname}`, 'claude://claude.ai/new');
  assert.equal(chat.searchParams.get('surface'), 'chat');
  assert.match(chat.searchParams.get('q') ?? '', /URL をコピーして、claude-company の画面に貼り付けてください/);

  const cowork = new URL(newSessionOpenUrl('cowork', { department: '企画部', name: 'A' }));
  assert.equal(`${cowork.protocol}//${cowork.host}${cowork.pathname}`, 'claude://cowork/new');
  assert.match(cowork.searchParams.get('q') ?? '', /claude-company の画面に貼り付けてください/);
});

test('sessionKindOf: URL first, then Claude Code link, then the chosen kind', () => {
  assert.equal(sessionKindOf({ url: 'claude://code/continue?session=local_abc' }), 'code');
  assert.equal(sessionKindOf({ url: 'claude://resume?session=aaa' }), 'code');
  assert.equal(sessionKindOf({ url: 'https://claude.ai/chat/x', kind: 'cowork' }), 'chat');
  assert.equal(sessionKindOf({ kind: 'cowork' }), 'cowork');
  assert.equal(sessionKindOf({ kind: 'chat' }), 'chat');
  assert.equal(sessionKindOf({ kind: 'code' }), 'code');
  assert.equal(sessionKindOf({}), 'none');
});

test('sessionKindOf: scheduled task URLs are scheduler, even when linked to Claude Code', () => {
  assert.equal(sessionKindOf({ url: 'https://claude.ai/scheduled-task/abc-123' }), 'scheduler');
  assert.equal(sessionKindOf({ url: 'https://claude.ai/scheduled-task/abc', claudeCodeConnected: true, kind: 'code' }), 'scheduler');
  assert.equal(sessionKindOf({ url: 'claude://claude.ai/scheduled-task/abc' }), 'scheduler');
  assert.equal(sessionKindOf({ url: 'claude://claude.ai/chat/abc' }), 'chat');
});

test('desktopOpenUrl opens claude:// links as they are and converts claude.ai links', () => {
  assert.equal(desktopOpenUrl('claude://code/continue?session=local_a'), 'claude://code/continue?session=local_a');
  assert.equal(desktopOpenUrl('https://claude.ai/chat/abc'), 'claude://claude.ai/chat/abc');
});

test('sessionOpenUrl prefers the linked Claude Code session, then url, otherwise null', () => {
  const url = 'https://claude.ai/chat/abc';
  assert.equal(sessionOpenUrl({ url, claudeCodeConnected: true, claudeCodeSessionId: 'aaa' }), 'claude://resume?session=aaa');
  assert.equal(sessionOpenUrl({ url, claudeCodeConnected: true }), 'claude://claude.ai/chat/abc');
  assert.equal(sessionOpenUrl({ url }), 'claude://claude.ai/chat/abc');
  assert.equal(sessionOpenUrl({}), null);
});

test('autoSessionTitle は Desktop のタイトル、無ければフォルダ名、長ければ 20 文字に切る', () => {
  assert.equal(autoSessionTitle(' 売上の  集計 ', '/Users/x/app'), '売上の 集計');
  assert.equal(autoSessionTitle(null, '/Users/x/my-app/'), 'my-app');
  assert.equal(autoSessionTitle('  ', null), 'Claude');
  const long = autoSessionTitle('あ'.repeat(30), null);
  assert.equal([...long].length, 20);
  assert.ok(long.endsWith('…'));
});

test('attentionOf は、対応待ちのうちいちばん急ぐ状態と人数を返す', () => {
  const on = (status: 'idle' | 'processing' | 'awaiting_approval' | 'awaiting_input') => ({ url: 'https://claude.ai/code/x', status, claudeCodeConnected: true });
  const chat = { url: 'https://claude.ai/chat/x', status: 'idle' as const };
  assert.equal(attentionOf([]), null);
  assert.equal(attentionOf([on('idle'), on('processing'), chat]), null);
  const both = attentionOf([{ status: 'idle' }, on('awaiting_input'), on('awaiting_approval'), chat]);
  assert.deepEqual([both?.emoji, both?.count], ['🙋', 3]);
  assert.equal(attentionOf([{ status: 'idle' }])?.emoji, '❗');
});
