import assert from 'node:assert/strict';
import { test } from 'node:test';
import { adfText, attachmentText, inScope, levelOf, onlyMove, taskDescription, ticketFields, ticketJql, toMove, toTicketTask, validateConnectionInput, validateTicketPatch, type JiraIssue } from '@/domain/ticket';
import { otherAction, taskAction, taskPrompt } from '@/domain/taskWork';
import type { Task } from '@/domain/types';

const conn = { siteUrl: 'https://acme.atlassian.net', spaceId: '10001', accountId: 'abc:1', startDateFieldId: 'customfield_1' };
const link = { id: 'l1', issueId: '5', issueKey: 'ABC-5', kind: 'work' as const, sessionId: null };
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
  const move = (id: string, key: string, required = false) => toMove({ id, name: id, to: { name: id, statusCategory: { key } }, fields: { r: { required, name: '解決状況' } } });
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
