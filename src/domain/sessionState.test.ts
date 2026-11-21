/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { claudeCodeOpenUrl, hookCandidates, isDesktopSessionId } from './sessionState';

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
