import assert from 'node:assert/strict';
import { test } from 'node:test';
import { crewPlace, parentStation, placeOf, shownFamily, ticketFamily } from '@/domain/ticketFamily';
import type { Task, TicketLevel, TicketParent } from '@/domain/types';

const up = (key: string, level: TicketLevel, status: TicketParent['status'] = 'doing'): TicketParent => ({ key, title: key, url: '', level, status });
const ticket = (key: string, parent: TicketParent | null, status: Task['status'] = 'todo') => ({ id: key, status, ticket: { key, level: 'task', parent } }) as Task;

test('ticketFamily は、親子を線でつなぎ、いちばん上のチケットごとに色を分ける', () => {
  const f = ticketFamily([ticket('A-10', null), ticket('A-2', up('A-10', 'epic')), ticket('A-3', up('A-2', 'task')), ticket('A-4', up('A-9', 'epic')), { id: 'local', status: 'todo' } as Task]);
  assert.deepEqual(f.links, [{ parent: 'A-10', child: 'A-2', root: 'A-10' }, { parent: 'A-2', child: 'A-3', root: 'A-10' }, { parent: 'A-9', child: 'A-4', root: 'A-9' }]);
  // 一覧に無い親だけを、姿として足す
  assert.deepEqual(f.parents.map((p) => p.key), ['A-9']);
  assert.deepEqual([...f.colors.keys()], ['A-9', 'A-10']);
  assert.notEqual(f.colors.get('A-9'), f.colors.get('A-10'));
});

test('ticketFamily は、完了したものを除き、親子が輪になっていても止まる', () => {
  assert.deepEqual(ticketFamily([ticket('A-1', up('A-2', 'epic'), 'done')]).links, []);
  assert.equal(ticketFamily([ticket('A-1', up('A-2', 'task')), ticket('A-2', up('A-1', 'task'))]).links.length, 2);
  assert.deepEqual(ticketFamily([ticket('A-1', up('A-1', 'task'))]).links, []);
  assert.equal(ticketFamily(null).parents.length, 0);
});

test('parentStation は、完了した親も、子が残っているあいだは持ち場に置く', () => {
  assert.deepEqual([parentStation(up('A', 'epic', 'todo')), parentStation(up('A', 'epic', 'done'))], ['todo', 'review']);
});

test('placeOf は、エピックだけを持ち場の横の休憩スペースに置く', () => {
  assert.deepEqual([placeOf('epic', 'doing'), placeOf('task', 'doing'), placeOf('subtask', 'todo'), placeOf(undefined, 'review')], ['lounge', 'doing', 'todo', 'review']);
});

test('shownFamily は、隠したチケットの線と、子のいなくなった親を外し、色は変えない', () => {
  const all = [ticket('A-2', up('A-1', 'epic')), ticket('A-3', up('A-2', 'task')), ticket('A-5', up('A-4', 'epic'))];
  const show = (...ids: string[]) => shownFamily(all, all.filter((t) => ids.includes(t.id)));
  assert.deepEqual(show('A-2', 'A-3', 'A-5'), ticketFamily(all));
  // 自分の担当の親を隠しても、「担当ではない親」としては出さない
  const f = show('A-3', 'A-5');
  assert.deepEqual([f.links.map((l) => l.child), f.parents.map((p) => p.key)], [['A-5'], ['A-4']]);
  assert.deepEqual(f.colors, ticketFamily(all).colors);
  assert.deepEqual(show().parents, []);
});

test('crewPlace は、いちばん近いエピックの班に入れる。隠した親をまたいでも、班は変わらない', () => {
  const all = [ticket('A-2', up('A-1', 'epic')), { ...ticket('A-3', up('A-2', 'task'), 'doing') }, ticket('A-9', null), { id: 'local', status: 'todo' } as Task];
  const f = ticketFamily(all);
  assert.deepEqual(all.map((task) => crewPlace({ task }, f).lane), ['A-1', 'A-1', '', '']);
  assert.deepEqual(crewPlace({ parent: f.parents[0] }, f), { kind: 'lounge', tier: 0, lane: 'A-1', key: 'A-1', above: null });
  assert.deepEqual([crewPlace({ task: all[1] }, f).kind, crewPlace({ task: all[1] }, f).above], ['doing', 'A-2']);
  const hidden = shownFamily(all, [all[1]]);
  assert.deepEqual([crewPlace({ task: all[1] }, hidden).lane, crewPlace({ task: all[1] }, hidden).above], ['A-1', null]);
});
