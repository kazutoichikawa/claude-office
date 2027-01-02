/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findRuns, latestRunsOf, runKinds } from '@/domain/latestRun';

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
  const runs = latestRunsOf(sessions, findRuns([
    q('cowork-remote-sessions', [
      run('cse_01Old', 'trig_01A', 100, { lastActivityAt: 900, unread: true }), // あとから会話を続けた・未読でも、古い回
      run('cse_01New', 'trig_01A', 300, { isRunning: true }),
      run('cse_01Gone', 'trig_01A', 400, { isArchived: true }),
      run('cse_01X', undefined, 500),
    ]),
    q('cowork-remote-sessions', { pages: [{ data: [run('cse_01B1', 'trig_01B', 50)] }, { data: [run('cse_01Mid', 'trig_01A', 200)] }] }),
    q('sessions_api_list_sessions', [run('cse_01Z', 'trig_01A', 999)]),
  ]));
  assert.deepEqual(runs, { a: { kind: 'cowork', url: 'https://claude.ai/cowork/cse_01New' }, b: { kind: 'cowork', url: 'https://claude.ai/cowork/cse_01B1' } });
});

test('latestRunsOf は、名前の頭が同じだけの別のタスクを混ぜない', () => {
  const sessions = [{ id: 'long', url: 'https://claude.ai/scheduled-task/trig_01AB' }];
  assert.deepEqual(latestRunsOf(sessions, findRuns([q('cowork-remote-sessions', [run('cse_01S', 'trig_01A', 1)])])), {});
});

const T0 = Date.parse('2027-01-02T04:44:44.060Z');
const U1 = '11111111-2222-3333-8444-555555555555';
const U2 = '22222222-2222-3333-8444-555555555555';
const chat = (uuid: string, at: number, isRun = true) => ({
  queryKey: ['hub_transcript', { orgUuid: 'org' }, { uuid }],
  state: { data: { messages: [{ created_at: new Date(at).toISOString() }], facts: isRun ? { run: true } : {} } },
});
const fired = (tasks: Record<string, number>) => q('saved-scheduled-tasks', Object.entries(tasks).map(([id, at]) => ({ id, lastRunAt: new Date(at).toISOString() })));

test('findRuns は、チャットで動いた回を、タスクの起動時刻から見つける', () => {
  const tasks = fired({ trig_01A: T0 + 6, trig_01B: T0 - 3_600_000 });
  assert.deepEqual(findRuns([tasks, chat(U1, T0)]), { trig_01A: { at: T0, url: `https://claude.ai/chat/${U1}` } });
  assert.deepEqual(findRuns([tasks, chat(U1, T0, false)]), {}); // 回ではない、ふつうのチャット
  assert.deepEqual(findRuns([tasks, chat(U1, T0 - 600_000)]), {}); // 前の回
  assert.deepEqual(findRuns([fired({ trig_01A: T0, trig_01B: T0 + 500 }), chat(U1, T0)]), {}); // どちらの回か決められない
});

test('findRuns は、見つけた回を覚えておき、次に動いたら古い回を返さない', () => {
  const known = findRuns([fired({ trig_01A: T0 }), chat(U1, T0)]);
  assert.deepEqual(findRuns([fired({ trig_01A: T0 })], known), known); // Desktop の記録が消えても残る
  const next = fired({ trig_01A: T0 + 86_400_000 });
  assert.deepEqual(findRuns([next], known), {});
  assert.deepEqual(findRuns([next, chat(U1, T0), chat(U2, T0 + 86_400_000)], known).trig_01A.url, `https://claude.ai/chat/${U2}`);
  // Cowork の一覧の更新が遅れているときも、前の回へは飛ばない
  assert.deepEqual(findRuns([next, q('cowork-remote-sessions', [run('cse_01Old', 'trig_01A', T0)])]), {});
});

test('スケジュールが動く種類は、動いた回に合わせ、まだ無ければ一覧の印から決める', () => {
  const tag = (id: string, ...tags: string[]) => ({ id, tags });
  const kinds = runKinds([q('saved-scheduled-tasks', [tag('trig_01A', 'cowork-scheduled', 'config:hub-lineage'), tag('trig_01B', 'cowork-scheduled'), tag('trig_01N')])]);
  const at = (id: string) => ({ id, url: `https://claude.ai/scheduled-task/trig_01${id}` });
  const sessions = [at('A'), at('B'), at('N')];
  assert.deepEqual(latestRunsOf(sessions, {}, kinds), { A: { kind: 'chat' }, B: { kind: 'cowork' } });
  const url = `https://claude.ai/chat/${U1}`;
  assert.deepEqual(latestRunsOf(sessions, { trig_01B: { at: 1, url } }, kinds).B, { kind: 'chat', url });
});
