import assert from 'node:assert/strict';
import { test } from 'node:test';
import { adfText, attachmentText, childrenJql, epicKeys, epicProgress, inScope, levelOf, keyInSpace, mergeSync, onlyMove, parentJql, parentTypeIds, spaceStatuses, stageOf, taskDescription, ticketFields, ticketJql, toMove, toTicketTask, validateConnectionInput, validateMapping, validateTicketPatch, type JiraIssue, type StatusMap } from '@/domain/ticket';
import { otherAction, taskAction, taskPrompt } from '@/domain/taskWork';
import type { Task } from '@/domain/types';

const conn = { siteUrl: 'https://acme.atlassian.net', spaceId: '10001', accountId: 'abc:1', startDateFieldId: 'customfield_1', statusMap: {} };
const link = { id: 'l1', connectionId: 'c1', issueId: '5', issueKey: 'ABC-5', kind: 'work' as const, sessionId: null };
const issue = (fields: JiraIssue['fields'] = {}): JiraIssue => ({
  id: '5', key: 'ABC-5',
  fields: { summary: '見積もり', project: { id: '10001' }, assignee: { accountId: 'abc:1' }, status: { name: '進行中', statusCategory: { key: 'indeterminate' } }, ...fields },
});

test('ticketJql は、スペース・自分の担当・未完了で絞り、値を引用符から抜け出させない', () => {
  assert.equal(ticketJql(conn), 'project = "10001" AND assignee = "abc:1" AND statusCategory != Done ORDER BY created ASC');
  assert.ok(ticketJql({ spaceId: '1" OR 1', accountId: 'a' }).startsWith('project = "1\\" OR 1"'));
  assert.ok(ticketFields(conn).includes('customfield_1'));
  assert.ok(!ticketFields({ startDateFieldId: null }).includes('customfield_1'));
});

test('inScope は、完了・担当の変更・別のスペースを外す', () => {
  assert.equal(inScope(issue(), conn), true);
  assert.equal(inScope(issue({ status: { statusCategory: { key: 'done' } } }), conn), false);
  assert.equal(inScope(issue({ assignee: null }), conn), false);
  assert.equal(inScope(issue({ project: { id: '2' } }), conn), false);
});

test('toTicketTask は、日程とステータスをタスクの形にする', () => {
  const both = toTicketTask(link, issue({ duedate: '2027-01-05', customfield_1: '2027-01-02' }), conn);
  assert.deepEqual([both.title, both.status, both.startDate, both.endDate, both.ticket?.statusName], ['見積もり', 'doing', '2027-01-02', '2027-01-05', '進行中']);
  assert.equal(both.ticket?.url, 'https://acme.atlassian.net/browse/ABC-5');
  const dueOnly = toTicketTask(link, issue({ duedate: '2027-01-05' }), conn);
  assert.deepEqual([dueOnly.startDate, dueOnly.endDate], ['2027-01-05', '2027-01-05']);
  const reversed = toTicketTask(link, issue({ duedate: '2027-01-05', customfield_1: '2027-02-01' }), conn);
  assert.equal(reversed.startDate, '2027-01-05');
  assert.equal(toTicketTask(link, issue({ customfield_1: '2027-01-02' }), conn).startDate, null);
});

test('取得できていないチケットは、キーだけを出し、始めるボタンを出さない', () => {
  const t = toTicketTask(link, undefined, conn);
  assert.deepEqual([t.title, t.ticket?.loaded], ['ABC-5', false]);
  assert.equal(taskAction(t, undefined), null);
  assert.equal(taskAction(toTicketTask(link, issue({ status: { statusCategory: { key: 'new' } } }), conn), undefined)?.label, '作業開始');
});

test('チケットへの指示には、レビュー中に進むしるしを頼まない', () => {
  const t = { ...toTicketTask(link, issue(), conn), steps: '1. 調べる' };
  const p = taskPrompt(t, 'work', { kind: 'code' });
  assert.ok(p.includes('1. 調べる') && p.includes('/browse/ABC-5'));
  assert.ok(!p.includes('[作業完了]'));
});

test('validateTicketPatch は、送られた項目だけを返し、正しくない入力を断る', () => {
  assert.deepEqual(validateTicketPatch({ title: ' a ' }), { ok: true, value: { title: 'a' } });
  assert.deepEqual(validateTicketPatch({ startDate: null, endDate: null }), { ok: true, value: { startDate: null, endDate: null } });
  for (const bad of [null, { title: '' }, { title: 'a\nb' }, { title: 'あ'.repeat(256) }, { kind: 'x' }, { startDate: '2027-01-02' }, { startDate: '2027-01-02', endDate: '2027-01-01' }])
    assert.equal(validateTicketPatch(bad).ok, false, JSON.stringify(bad));
});

test('validateConnectionInput は、atlassian.net のサイトだけを受け付ける', () => {
  const ok = validateConnectionInput({ siteUrl: 'acme.atlassian.net/jira/x', spaceKey: 'abc', accountEmail: 'me@example.com' });
  assert.deepEqual(ok, { ok: true, value: { siteUrl: 'https://acme.atlassian.net', spaceKey: 'ABC', accountEmail: 'me@example.com' } });
  for (const siteUrl of ['', 'https://evil.example/acme.atlassian.net', 'https://acme.atlassian.net.evil.example', 'http://localhost'])
    assert.equal(validateConnectionInput({ siteUrl, spaceKey: 'ABC', accountEmail: 'me@example.com' }).ok, false, siteUrl);
  assert.equal(validateConnectionInput({ siteUrl: 'acme.atlassian.net', spaceKey: 'A B', accountEmail: 'me@example.com' }).ok, false);
  assert.equal(validateConnectionInput({ siteUrl: 'acme.atlassian.net', spaceKey: 'ABC', accountEmail: 'me' }).ok, false);
});

test('taskDescription に書いた手順などは、adfText で読み戻せる', () => {
  const t: Task = { id: 't', title: 'x', kind: 'build', status: 'todo', startDate: '2027-01-01', endDate: '2027-01-03', refUrl: 'https://example.com/a', meeting: '定例', minutes: 30, steps: '1. 開く\n\n2. 直す', files: [], stepsState: 'ready', sessionId: null };
  const text = adfText(taskDescription(t));
  for (const s of ['1. 開く\n\n2. 直す', '参照URL：https://example.com/a', '定例', '30分', '1/1 – 1/3']) assert.ok(text.includes(s), s);
  // 空の文字のノードは Jira が受け付けない
  assert.ok(!JSON.stringify(taskDescription(t)).includes('"text":""'));
  assert.deepEqual(taskDescription({ ...t, startDate: null, endDate: null, refUrl: '', meeting: '', minutes: null, steps: '' }).content, []);
});

test('adfText は、箇条書き・表・リンクカードを文字にする', () => {
  const p = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
  const li = (...content: unknown[]) => ({ type: 'listItem', content });
  assert.equal(adfText({ type: 'doc', content: [{ type: 'orderedList', content: [li(p('a'), { type: 'bulletList', content: [li(p('b'))] }), li(p('c'))] }] }), '1. a\n  - b\n2. c');
  assert.equal(adfText({ type: 'doc', content: [{ type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [p('x')] }, { type: 'tableCell', content: [p('y')] }] }] }] }), 'x | y');
  assert.equal(adfText({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'inlineCard', attrs: { url: 'https://e.com' } }] }] }), 'https://e.com');
  assert.equal(adfText(null), '');
});

test('チケットのボタンは、手順を作成を出さずに、作業開始から作業確認に変わる', () => {
  const t = toTicketTask(link, issue({ status: { name: 'To Do', statusCategory: { key: 'new' } } }), conn);
  assert.deepEqual(taskAction(t, undefined), { label: '作業開始', run: 'start', job: 'work' });
  assert.equal(taskAction({ ...t, status: 'doing' }, undefined)?.job, 'work');
  assert.equal(otherAction(t, undefined), null);
  // エピックは始められない。始まったセッションがあれば開ける
  assert.ok(t.ticket);
  const epic = { ...t, ticket: { ...t.ticket, level: 'epic' as const } };
  const sent = { id: 's', title: 's', color: '#fff', departmentId: null, status: 'idle', url: 'https://claude.ai/code/s' } as const;
  for (const status of ['todo', 'doing', 'review'] as const) assert.equal(taskAction({ ...epic, status }, undefined), null);
  assert.equal(taskAction(epic, { ...sent, url: undefined }), null);
  assert.equal(taskAction(epic, sent)?.run, 'open');
  assert.equal(taskAction(toTicketTask(link, undefined, conn), undefined), null);
});

test('attachmentText は、添付ファイルの名前を並べる', () => {
  assert.equal(attachmentText(issue()), '');
  assert.match(attachmentText(issue({ attachment: [{ filename: 'a.pdf' }, { filename: 'b.txt' }] })), /- a\.pdf\n- b\.txt$/);
});

test('onlyMove は、行き先が1つで、入れる項目が無いときだけ選ぶ', () => {
  const map: StatusMap = {};
  const move = (id: string, key: string, required = false) => toMove({ id, name: id, to: { name: id, statusCategory: { key } }, fields: { r: { required, name: '解決状況' } } }, map);
  assert.equal(onlyMove([move('1', 'new'), move('2', 'indeterminate')], 'doing')?.id, '2');
  assert.equal(onlyMove([move('2', 'indeterminate'), move('3', 'indeterminate')], 'doing'), null);
  assert.equal(onlyMove([move('2', 'indeterminate', true)], 'doing'), null);
  assert.deepEqual(move('2', 'done', true).needs, ['解決状況']);
});

test('toTicketTask は、階層と親のチケットを付ける', () => {
  assert.deepEqual([{ hierarchyLevel: 1 }, { hierarchyLevel: 2 }, { hierarchyLevel: 0 }, { hierarchyLevel: -1, subtask: true }, { subtask: true }, undefined].map(levelOf), ['epic', 'epic', 'task', 'subtask', 'subtask', 'task']);
  const parent = { key: 'ABC-1', fields: { summary: '新しい画面', issuetype: { hierarchyLevel: 1 }, status: { statusCategory: { key: 'indeterminate' } } } };
  assert.deepEqual(toTicketTask(link, issue({ parent }), conn).ticket?.parent, { key: 'ABC-1', title: '新しい画面', url: 'https://acme.atlassian.net/browse/ABC-1', level: 'epic', status: 'doing' });
  assert.equal(toTicketTask(link, issue(), conn).ticket?.parent, null);
  assert.ok(['issuetype', 'parent'].every((f) => ticketFields(conn).includes(f)));
});

test('stageOf は、選んだ持ち場を分類より優先し、完了は変えない', () => {
  const s = (id: string, key: string) => ({ id, statusCategory: { key } });
  const map: StatusMap = { '3': 'review', '9': 'todo' };
  assert.equal(stageOf(s('3', 'indeterminate'), map), 'review');
  assert.equal(stageOf(s('4', 'indeterminate'), map), 'doing');
  assert.equal(stageOf(s('9', 'done'), map), 'done');
  assert.equal(stageOf(undefined, map), 'todo');
  assert.equal(toTicketTask(link, issue({ status: { name: 'IN REVIEW', ...s('3', 'indeterminate') } }), { ...conn, statusMap: map }).status, 'review');
  // レビュー中を分けると、進行中の行き先が1つに決まる
  const moves = [s('3', 'indeterminate'), s('4', 'indeterminate')].map((to) => toMove({ id: to.id, name: to.id, to }, map));
  assert.equal(onlyMove(moves, 'doing')?.id, '4');
});

test('spaceStatuses は、種類ごとに重なるステータスをまとめ、進む順に並べる', () => {
  const s = (id: string, key: string) => ({ id, name: `s${id}`, statusCategory: { key } });
  const list = spaceStatuses([{ statuses: [s('9', 'done'), s('3', 'indeterminate'), s('1', 'new')] }, { statuses: [s('1', 'new'), s('2', 'new')] }, {}]);
  assert.deepEqual(list.map((x) => [x.id, x.auto]), [['1', 'todo'], ['2', 'todo'], ['3', 'doing'], ['9', 'done']]);
});

test('validateMapping は、スペースにあるものだけを受け付け、自動と同じ対応は残さない', () => {
  const probe = {
    issueTypes: [{ id: '10', name: 'タスク' }],
    dateFields: [{ id: 'customfield_1', name: 'Start date' }],
    statuses: [{ id: '1', name: 'To Do', auto: 'todo' as const }, { id: '3', name: 'IN REVIEW', auto: 'doing' as const }, { id: '9', name: '完了', auto: 'done' as const }],
  };
  const ok = { issueTypeId: '10', startDateFieldId: null, statusMap: { '1': 'todo', '3': 'review', '9': 'todo', '77': 'doing' } };
  assert.deepEqual(validateMapping(ok, probe), { ok: true, value: { issueTypeId: '10', startDateFieldId: null, statusMap: { '3': 'review' } } });
  for (const wrong of [{ issueTypeId: 'x' }, { startDateFieldId: 'summary' }, { startDateFieldId: undefined }, { statusMap: { '3': 'done' } }, { statusMap: null }]) assert.equal(validateMapping({ ...ok, ...wrong }, probe).ok, false);
});

test('mergeSync は、いちばん古い時刻を出し、いくつもあれば失敗のわけにキーを付ける', () => {
  const at = (key: string, syncedAt: number | null, error: string | null = null) => ({ space: { id: key, key, siteUrl: 'https://acme.atlassian.net' }, syncedAt, error });
  assert.deepEqual(mergeSync([]), { spaces: [], syncedAt: null, error: null });
  assert.equal(mergeSync([at('ABC', 1, 'だめ')]).error, 'だめ');
  const two = mergeSync([at('ABC', 5), at('XYZ', 3, 'だめ')]);
  assert.deepEqual([two.syncedAt, two.error, two.spaces.map((s) => s.key)], [3, 'XYZ：だめ', ['ABC', 'XYZ']]);
  assert.equal(mergeSync([at('ABC', 5), at('XYZ', null)]).syncedAt, null);
});

test('epicProgress は、エピックの下のタスクとサブタスクを、担当を問わずに数える', () => {
  const at = (key: string, level: number, up: string | null, category = 'new', duedate: string | null = null): JiraIssue => ({
    id: key, key, fields: { duedate, issuetype: { hierarchyLevel: level }, status: { statusCategory: { key: category } }, parent: up ? { key: up, fields: { issuetype: { hierarchyLevel: level + 1 } } } : null },
  });
  // 自分の担当のエピックと、自分のタスクの親のエピック。サブタスクの親は数えない
  assert.deepEqual(epicKeys([at('E-1', 1, null), at('T-9', 0, 'E-2'), at('T-8', 0, 'E-2'), at('S-9', -1, 'T-7')]), ['E-1', 'E-2']);
  const all = [
    at('E-1', 1, null, 'indeterminate', '2027-01-15'), at('T-1', 0, 'E-1', 'done'), at('T-2', 0, 'E-1'), at('S-1', -1, 'T-1', 'done'), at('S-2', -1, 'T-2', 'done'), at('S-3', -1, 'T-2'),
    at('E-2', 1, null), at('X-1', 0, 'E-3', 'done'), at('L-1', 0, 'L-2'), at('L-2', 0, 'L-1'),
  ];
  const found = epicProgress(['E-1', 'E-2'], [...all, all[1]]); // 重なって返っても1つに数える
  assert.deepEqual(found.get('E-1'), { dueDate: '2027-01-15', tasks: { done: 1, total: 2 }, subtasks: { done: 2, total: 3 } });
  assert.deepEqual(found.get('E-2'), { dueDate: null, tasks: { done: 0, total: 0 }, subtasks: { done: 0, total: 0 } });
  // 自分のエピックにも、一覧に無い親のエピックにも付く
  const parent = { key: 'E-1', fields: { issuetype: { hierarchyLevel: 1 } } };
  assert.equal(toTicketTask(link, issue({ parent }), conn, found).ticket?.parent?.epic?.tasks.total, 2);
  assert.equal(toTicketTask(link, { ...issue(), key: 'E-1' }, conn, found).ticket?.epic?.subtasks.done, 2);
  assert.equal(childrenJql(['E-1', 'E"2'], true), 'key in ("E-1", "E\\"2") OR parent in ("E-1", "E\\"2") ORDER BY created ASC');
  assert.equal(childrenJql(['T-1'], false), 'parent in ("T-1") ORDER BY created ASC');
});

// ---------- 移すときの親 ----------

const types = [
  { id: '1', name: 'エピック', hierarchyLevel: 1 },
  { id: '2', name: 'タスク', hierarchyLevel: 0 },
  { id: '3', name: 'バグ' },
  { id: '4', name: 'サブタスク', subtask: true },
  { id: '5', name: 'イニシアチブ', hierarchyLevel: 2 },
];

test('親にできる種類は、タスクならすぐ上のエピック、サブタスクならふつうのチケット。エピックには無い', () => {
  assert.deepEqual(parentTypeIds(types, 'task'), ['1']);
  assert.deepEqual(parentTypeIds(types, 'subtask'), ['2', '3']);
  assert.deepEqual(parentTypeIds(types, 'epic'), []);
});

test('親の検索は、担当で絞らず、完了を除き、新しく変わった順に並べる', () => {
  assert.equal(parentJql('10001', ['2', '3'], ' '), 'project = "10001" AND issuetype in ("2", "3") AND statusCategory != Done ORDER BY updated DESC');
});

test('親の検索の言葉は、語ごとに件名と照らし、検索の記号と引用符を効かせない', () => {
  const jql = parentJql('1', ['1'], '請求書 "a" OR (b*)');
  assert.ok(jql.includes('(summary ~ "請求書" OR summary ~ "請求書*") AND (summary ~ "a" OR summary ~ "a*")'));
  assert.ok(jql.includes('(summary ~ "b" OR summary ~ "b*")'));
  // 記号だけなら、絞らない
  assert.equal(parentJql('1', ['1'], '"*"'), parentJql('1', ['1'], ''));
});

test('番号で探すときは、数字だけでもよく、ほかのスペースの番号は使わない', () => {
  assert.equal(keyInSpace('ABC', '12'), 'ABC-12');
  assert.equal(keyInSpace('ABC', ' abc-12 '), 'ABC-12');
  assert.equal(keyInSpace('ABC', 'XYZ-12'), null);
  assert.equal(keyInSpace('ABC', '請求書 12'), null);
});
