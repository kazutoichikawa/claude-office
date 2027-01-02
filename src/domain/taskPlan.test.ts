import assert from 'node:assert/strict';
import { test } from 'node:test';
import { boardGroups, boardRows, shownTasks, ticketStatuses, dueLabel, dueOf, dayInfo, monthStart, newTaskDefaults, resized, spanLabel, toDay, todayOf, toIso, validateTaskInput } from '@/domain/taskPlan';
import type { Task } from '@/domain/types';

test('日付は通し番号と行き来でき、年や月をまたいでもずれない', () => {
  for (const iso of ['2026-12-31', '2027-01-01', '2028-02-29']) assert.equal(toIso(toDay(iso)), iso);
  assert.equal(toDay('2027-01-01') - toDay('2026-12-31'), 1);
  assert.equal(toIso(todayOf(new Date(2026, 11, 30, 0, 5))), '2026-12-30');
  assert.equal(toIso(todayOf(new Date(2026, 11, 30, 23, 55))), '2026-12-30');
  assert.equal(toIso(monthStart(toDay('2026-12-30'))), '2026-12-01');
  assert.equal(dayInfo(toDay('2026-12-30')).weekday, 3);
  assert.equal(spanLabel(toDay('2026-12-30'), toDay('2027-01-03')), '12/30 – 1/3');
});

test('newTaskDefaults は、調査・TODO・今日で始める', () => {
  const { kind, status, startDate, endDate } = newTaskDefaults(new Date(2027, 0, 3, 0, 5));
  assert.deepEqual({ kind, status, startDate, endDate }, { kind: 'research', status: 'todo', startDate: '2027-01-03', endDate: '2027-01-03' });
});

test('resized は、反対の端を越えない', () => {
  assert.deepEqual(resized({ start: 3, end: 5 }, 'start', 9), { start: 5, end: 5 });
  assert.deepEqual(resized({ start: 3, end: 5 }, 'end', 1), { start: 3, end: 3 });
  assert.deepEqual(resized({ start: 3, end: 5 }, 'end', 8), { start: 3, end: 8 });
});

test('validateTaskInput は、作成では既定値を補い、編集では送られた項目だけを返す', () => {
  assert.deepEqual(validateTaskInput({ title: ' 見積もり ', kind: 'research' }, false), {
    ok: true,
    value: { title: '見積もり', kind: 'research', status: 'todo', startDate: null, endDate: null, refUrl: '', meeting: '', minutes: null, steps: '', sessionId: null },
  });
  assert.deepEqual(validateTaskInput({ status: 'review' }, true), { ok: true, value: { status: 'review' } });
  assert.deepEqual(validateTaskInput({ sessionId: null }, true), { ok: true, value: { sessionId: null } });
});

test('validateTaskInput は、正しくない入力を断る', () => {
  assert.equal(validateTaskInput({ title: '種別なし' }, false).ok, false);
  for (const bad of [
    { title: ' ' },
    { title: 'x'.repeat(81) },
    { status: 'waiting' },
    { status: 'backlog' },
    { kind: 'chat' },
    { startDate: '2026-12-30' },
    { startDate: '2026-02-30', endDate: '2026-03-01' },
    { startDate: '2027-01-02', endDate: '2027-01-01' },
    { startDate: '9999-01-01', endDate: '9999-01-02' },
    { sessionId: 3 },
    { refUrl: 'javascript:alert(1)' },
    { refUrl: 'https://' },
    { minutes: 0 },
    { minutes: 1.5 },
    { minutes: '30' },
    { steps: 'x'.repeat(5001) },
  ])
    assert.equal(validateTaskInput(bad, true).ok, false, JSON.stringify(bad));
});

test('dueOf は、期日まで2日以内を soon、過ぎたら late にし、完了と日程なしは見ない', () => {
  const today = toDay('2026-12-30');
  const due = (endDate: string | null, status: 'doing' | 'done' = 'doing') => dueOf({ endDate, status }, today);
  assert.deepEqual(['2027-01-02', '2027-01-01', '2026-12-30', '2026-12-29'].map((d) => due(d)), [null, 'soon', 'soon', 'late']);
  assert.equal(due('2026-12-29', 'done'), null);
  assert.equal(due(null), null);
});

test('dueLabel は、残りの日数か超過した日数を書く', () => {
  const label = (endDate: string) => dueLabel({ endDate, status: 'todo' }, toDay('2026-12-30'));
  assert.deepEqual(['2027-01-02', '2027-01-01', '2026-12-31', '2026-12-30', '2026-12-27'].map(label), ['', 'あと2日', 'あと1日', '今日まで', '3日超過']);
});

const planned = (id: string, startDate: string | null, ticket?: { up?: string; level?: string }) =>
  ({
    id,
    startDate,
    endDate: startDate,
    ...(ticket ? { ticket: { key: id, level: ticket.level ?? 'task', parent: ticket.up ? { key: ticket.up, title: ticket.up, url: '', level: 'epic' } : null } } : {}),
  }) as Task;
const outline = (rows: ReturnType<typeof boardRows>) => rows.map((r) => `${'>'.repeat(r.depth)}${r.task ? r.task.id : `(${r.parent.key})`}`);

test('boardRows は、チケットを上にまとめ、それぞれ締め切りの近い順・日程なしは下にする', () => {
  const list = [planned('t-none', null), planned('t-late', '2027-01-05'), planned('j-none', null, {}), planned('t-early', '2027-01-01'), planned('j-late', '2027-02-01', {}), planned('j-early', '2027-01-10', {})];
  assert.deepEqual(outline(boardRows(list)), ['j-early', 'j-late', 'j-none', 't-early', 't-late', 't-none']);
  assert.equal(list[0].id, 't-none');
});

test('boardRows は、エピック → タスク → サブタスクの順に入れ子にし、日程の無い親は子の締め切りで並べる', () => {
  const list = [
    planned('sub', '2027-01-03', { up: 'child-b' }), planned('other', '2027-01-04', {}), planned('child-a', '2027-01-09', { up: 'epic' }),
    planned('child-b', null, { up: 'epic' }), planned('epic', null, { level: 'epic' }), planned('local', '2026-12-01'),
  ];
  assert.deepEqual(outline(boardRows(list)), ['epic', '>child-b', '>>sub', '>child-a', 'other', 'local']);
});

test('boardRows は、始まりではなく締め切りで並べ、急ぐ子のいるエピックを先にする', () => {
  const until = (t: Task, endDate: string) => ({ ...t, endDate });
  const list = [
    until(planned('long', '2027-01-01'), '2027-01-20'), until(planned('short', '2027-01-05'), '2027-01-06'), until(planned('same-late', '2027-01-06'), '2027-01-06'),
    until(planned('calm', '2027-01-01', {}), '2027-01-10'), until(planned('epic', '2027-01-01', { level: 'epic' }), '2027-03-31'), until(planned('urgent', '2027-01-02', { up: 'epic' }), '2027-01-03'),
  ];
  assert.deepEqual(outline(boardRows(list)), ['epic', '>urgent', 'calm', 'short', 'same-late', 'long']);
});

test('boardRows は、一覧に無い親を見出しにし、隠している親のさらに親もたどる', () => {
  const sub = planned('sub', null, { up: 'mid' });
  const sibling = planned('sibling', null, { up: 'epic' });
  assert.deepEqual(outline(boardRows([sub, sibling])), ['(mid)', '>sub', '(epic)', '>sibling']);
  assert.deepEqual(outline(boardRows([sub, sibling], [sub, sibling, planned('mid', null, { up: 'epic' })])), ['(epic)', '>sibling', '>(mid)', '>>sub']);
});

test('boardRows は、親子が輪になっていても、どのチケットも1度ずつ出す', () => {
  const rows = boardRows([planned('a', null, { up: 'b' }), planned('b', null, { up: 'a' }), planned('self', null, { up: 'self' })]);
  assert.deepEqual(rows.map((r) => r.task?.id).sort(), ['a', 'b', 'self']);
});

test('boardGroups は、エピックごとにまとめ、エピックの無いチケットとこのアプリのタスクは後ろにする', () => {
  const list = [
    planned('local', '2026-12-01'), planned('alone', '2026-12-02', {}), planned('epic', null, { level: 'epic' }), planned('child', null, { up: 'epic' }),
    planned('sub', null, { up: 'child', level: 'subtask' }), planned('other', null, { up: 'not-mine' }),
  ];
  const groups = boardGroups(boardRows(list));
  assert.deepEqual(groups.map((g) => [g.key, ...outline(g.rows)]), [['epic', 'child', '>sub'], ['not-mine', 'other'], ['none', 'alone'], ['local', 'local']]);
  assert.equal(groups[1].epic?.parent?.key, 'not-mine');
  assert.deepEqual(boardGroups([]), []);
});

const at = (id: string, status: Task['status'], statusName: string, level: 'epic' | 'task' | 'subtask' = 'task', up?: string) =>
  ({ id, title: id, status, ticket: { key: id, level, statusName, parent: up ? { key: up, title: up, url: '', level: 'epic', status: 'todo' } : null } }) as Task;

test('ticketStatuses は、Jira のステータスを進む順にまとめて数える。このアプリのタスクと、未取得のチケットは入れない', () => {
  const list = [at('a', 'doing', 'In Review'), at('b', 'todo', 'To Do'), at('c', 'todo', 'BACKLOG'), at('d', 'todo', 'To Do'), at('e', 'todo', ''), { id: 'local', status: 'todo' } as Task];
  assert.deepEqual(ticketStatuses(list).map((s) => [s.name, s.count]), [['BACKLOG', 1], ['To Do', 2], ['In Review', 1]]);
});

test('shownTasks は、完了を除き、Jira のステータスで隠し、中に出すものがあるエピックは残す', () => {
  const local = { id: 'local', status: 'todo' } as Task;
  const list = [{ id: 'finished', status: 'done' } as Task, at('epic', 'todo', 'To Do', 'epic'), at('task', 'todo', 'BACKLOG', 'task', 'epic'), at('sub', 'doing', 'Doing', 'subtask', 'task'), at('alone', 'todo', 'To Do'), local];
  const ids = (names: string[]) => shownTasks(list, names).map((t) => t.id);
  assert.deepEqual(ids([]), ['epic', 'task', 'sub', 'alone', 'local']);
  assert.deepEqual(ids(['To Do']), ['epic', 'task', 'sub', 'local']);
  assert.deepEqual(ids(['To Do', 'BACKLOG']), ['epic', 'sub', 'local']); // 間のタスクは、見出しとして boardRows が足す
  assert.deepEqual(ids(['To Do', 'BACKLOG', 'Doing']), ['local']);
});
