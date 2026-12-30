/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { latestRunsOf } from '@/domain/latestRun';

const q = (name: string, data: unknown) => ({ queryKey: [name], state: { data } });
const run = (sessionId: string, scheduledTaskId: string | undefined, createdAt: number, more = {}) => ({ sessionId, scheduledTaskId, createdAt, lastActivityAt: createdAt, ...more });

test('latestRunsOf は、スケジュールのタスクごとに、最後に始まった回を返す', () => {
  const sessions = [
    { id: 'a', url: 'https://claude.ai/scheduled-task/trig_01A' },
    { id: 'b', url: 'https://claude.ai/scheduled-task/trig_01B' },
    { id: 'none', url: 'https://claude.ai/scheduled-task/trig_01N' },
    { id: 'chat', url: 'https://claude.ai/cowork/cse_01X' },
    { id: 'lone' },
  ];
  const runs = latestRunsOf(sessions, [
    q('cowork-remote-sessions', [
      run('cse_01Old', 'trig_01A', 100, { lastActivityAt: 900, unread: true }), // あとから会話を続けた・未読でも、古い回
      run('cse_01New', 'trig_01A', 300, { isRunning: true }),
      run('cse_01Gone', 'trig_01A', 400, { isArchived: true }),
      run('cse_01X', undefined, 500),
    ]),
    q('cowork-remote-sessions', { pages: [{ data: [run('cse_01B1', 'trig_01B', 50)] }, { data: [run('cse_01Mid', 'trig_01A', 200)] }] }),
    q('sessions_api_list_sessions', [run('cse_01Z', 'trig_01A', 999)]),
  ]);
  assert.deepEqual(runs, { a: 'https://claude.ai/cowork/cse_01New', b: 'https://claude.ai/cowork/cse_01B1' });
});

test('latestRunsOf は、名前の頭が同じだけの別のタスクを混ぜない', () => {
  const sessions = [{ id: 'long', url: 'https://claude.ai/scheduled-task/trig_01AB' }];
  assert.deepEqual(latestRunsOf(sessions, [q('cowork-remote-sessions', [run('cse_01S', 'trig_01A', 1)])]), {});
});
