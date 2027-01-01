/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  autoSessionTitle,
  claudeCodeOpenUrl,
  createLinkToken,
  desktopOpenUrl,
  isClaudeCodeSessionId,
  findLinkToken,
  isDesktopSessionId,
  linkMarker,
  nameFromPrompt,
  newSessionOpenUrl,
  sessionKindOf,
  sessionOpenUrl,
} from '@/domain/sessionState';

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

test('linkMarker and findLinkToken round-trip; other text is ignored', () => {
  const token = createLinkToken();
  assert.match(token, /^[a-z0-9]{8}$/);
  assert.equal(findLinkToken(`作業します\n\n${linkMarker(token)}`), token);
  assert.equal(findLinkToken('[claude-office:ab]'), null);
  assert.equal(findLinkToken('[claude-company:abcd1234]'), 'abcd1234');
  assert.equal(findLinkToken('no marker'), null);
  assert.equal(findLinkToken(undefined), null);
});

test('newSessionOpenUrl builds the Desktop deep link for each kind', () => {
  const code = new URL(newSessionOpenUrl('code', { department: '企画部', name: 'Claude 2', token: 'abcd1234' }));
  assert.equal(`${code.protocol}//${code.host}${code.pathname}`, 'claude://code/new');
  assert.match(code.searchParams.get('q') ?? '', /企画部の「Claude 2」/);
  assert.match(code.searchParams.get('q') ?? '', /\[claude-office:abcd1234\]$/);

  const chat = new URL(newSessionOpenUrl('chat', { department: '企画部', name: 'A', token: 'abcd1234' }));
  assert.equal(`${chat.protocol}//${chat.host}${chat.pathname}`, 'claude://claude.ai/new');
  assert.equal(chat.searchParams.get('surface'), 'chat');
  assert.equal(chat.searchParams.get('q'), '企画部の「A」として作業を始めます。');

  const lobby = new URL(newSessionOpenUrl('chat', { name: 'A' }));
  assert.equal(lobby.searchParams.get('q'), '「A」として作業を始めます。');

  const scheduler = new URL(newSessionOpenUrl('scheduler', { department: '企画部', name: 'A', token: 'abcd1234' }));
  assert.equal(`${scheduler.protocol}//${scheduler.host}${scheduler.pathname}`, 'claude://cowork/new');
  assert.match(scheduler.searchParams.get('q') ?? '', /^企画部の「A」のスケジュールのタスクを作ります。/);

  const cowork = new URL(newSessionOpenUrl('cowork', { department: '企画部', name: 'A', token: 'abcd1234' }));
  assert.equal(`${cowork.protocol}//${cowork.host}${cowork.pathname}`, 'claude://cowork/new');
  assert.equal(cowork.searchParams.get('q'), '企画部の「A」として作業を始めます。');
});

test('nameFromPrompt は、「〇〇として作業を始めます」の〇〇を読む', () => {
  const sent = (o: { department?: string; name: string }) => new URL(newSessionOpenUrl('code', { ...o, token: 'abcd1234' })).searchParams.get('q');
  assert.equal(nameFromPrompt(sent({ department: '開発', name: 'ログイン修正' }), '開発'), 'ログイン修正');
  assert.equal(nameFromPrompt(sent({ name: 'Claude 2' })), 'Claude 2');
  // 送る前に書き換えた・「」を外した
  for (const p of ['開発の「調査の係」', '開発の調査の係', '「開発」の調査の係', '別の部署の「調査の係」']) assert.equal(nameFromPrompt(`${p}として作業を始めます。\n\n続き`, '開発'), '調査の係', p);
  assert.equal(nameFromPrompt(`「${'あ'.repeat(30)}」として作業を始めます。`), `${'あ'.repeat(19)}…`);
  for (const p of ['こんにちは', '開発の「」として作業を始める', 'タスク「A」の作業を始めます。', '開発のとして作業を始めます。', undefined]) assert.equal(nameFromPrompt(p, '開発'), null);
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
  // スケジュールのタスクは、動かした回があればそちら
  assert.equal(sessionOpenUrl({ url: 'https://claude.ai/scheduled-task/trig_01T' }, 'https://claude.ai/cowork/cse_01'), 'claude://claude.ai/cowork/cse_01');
});

test('autoSessionTitle は Desktop のタイトル、無ければフォルダ名、長ければ 20 文字に切る', () => {
  assert.equal(autoSessionTitle(' 売上の  集計 ', '/Users/x/app'), '売上の 集計');
  assert.equal(autoSessionTitle(null, '/Users/x/my-app/'), 'my-app');
  assert.equal(autoSessionTitle('  ', null), 'Claude');
  const long = autoSessionTitle('あ'.repeat(30), null);
  assert.equal([...long].length, 20);
  assert.ok(long.endsWith('…'));
});

test('isClaudeCodeSessionId: UUID だけを通し、claude のオプションになる値を断る', () => {
  assert.equal(isClaudeCodeSessionId('0b9d4c1e-1a2b-4c3d-8e4f-0123456789ab'), true);
  for (const v of ['--dangerously-skip-permissions', '--version', '', 'abc', ' 0b9d4c1e-1a2b-4c3d-8e4f-0123456789ab', '0b9d4c1e-1a2b-4c3d-8e4f-0123456789ab\n', null, 1]) {
    assert.equal(isClaudeCodeSessionId(v), false, String(v));
  }
});
