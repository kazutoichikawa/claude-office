import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findLinkToken } from '@/domain/sessionState';
import { canLinkUrl, crewOf, factoryCrew, kindOfUrl, otherAction, progressFromReply, stepsFromReply, stepsPasted, targetKind, taskAction, taskOnlyIds, taskPrompt, taskSessionTitle } from '@/domain/taskWork';
import type { Session, Task } from '@/domain/types';

const task = (over: Partial<Task> = {}): Task => ({
  id: 't', title: '見積もり', kind: 'build', status: 'todo', startDate: null, endDate: null, sessionId: null, refUrl: '', meeting: '', minutes: null, steps: '', files: [], stepsState: 'ready', ...over,
});
const session = (id: string, departmentId: string | null): Session => ({ id, title: id, color: '#fff', departmentId, status: 'idle' });

test('taskPrompt は、入れた項目だけを書き、目印で結びつけられる', () => {
  const p = taskPrompt(task({ steps: '1. 調べる', meeting: '定例', minutes: 30 }), 'steps', { kind: 'code', token: 'abcd1234' });
  assert.equal(findLinkToken(p), 'abcd1234');
  for (const s of ['見積もり', '1. 調べる', '定例', '30分']) assert.ok(p.includes(s), s);
  assert.ok(!p.includes('参照URL：'));
  assert.equal(findLinkToken(taskPrompt(task(), 'work', { kind: 'code' })), null);
});

test('progressFromReply は、手順を待つあいだは手順を、進行中では終わったしるしを見る', () => {
  const asked = { status: 'todo', stepsState: 'asked' } as const;
  const doing = { status: 'doing', stepsState: 'ready' } as const;
  assert.deepEqual(progressFromReply(asked, '例：<手順>…</手順>\n決まりました\n<手順>\n1. 開く\n2. 直す\n</手順>\n以上'), { steps: '1. 開く\n2. 直す' });
  assert.equal(progressFromReply(asked, 'どの会社の見積もりですか？'), null);
  assert.equal(progressFromReply(asked, '<手順>\n</手順>'), null);
  assert.deepEqual(progressFromReply(doing, '終わりました。\n[作業完了]\n'), { status: 'review' });
  assert.equal(progressFromReply(doing, '最後に [作業完了] と書きます。質問です'), null);
  assert.equal(progressFromReply({ status: 'todo', stepsState: 'ready' }, '<手順>1</手順>[作業完了]'), null);
});

test('crewOf は、いちばん進んでいる未完了のタスクで持ち場を決める', () => {
  const crew = crewOf([task({ sessionId: 'a', status: 'doing' }), task({ sessionId: 'a' }), task({ sessionId: 'b', status: 'done' }), task()]);
  assert.deepEqual([...crew].map(([id, t]) => [id, t.status]), [['a', 'doing']]);
  assert.equal(crewOf(null).size, 0);
});

test('factoryCrew は、完了していないタスクを、担当がまだいなくても出す', () => {
  const ticket = { key: 'ABC-1' } as Task['ticket'];
  const tasks = [
    task({ id: 'local' }), task({ id: 'mine', sessionId: 'a' }), task({ id: 'j-new', ticket }), task({ id: 'j-on', ticket, sessionId: 'b' }),
    task({ id: 'j-lost', ticket, sessionId: 'gone' }), task({ id: 'j-done', ticket, status: 'done' }),
  ];
  const crew = factoryCrew(tasks, [session('b', null), session('a', null), session('x', null)]);
  assert.deepEqual(crew.map((c) => [c.task.id, c.session?.id]), [['j-on', 'b'], ['mine', 'a'], ['local', undefined], ['j-new', undefined], ['j-lost', undefined]]);
  assert.deepEqual(factoryCrew(null, []), []);
});

test('taskOnlyIds は、タスクに紐づいた、部署の無い Claude だけ（完了していてもいなくても）', () => {
  const tasks = [task({ sessionId: 'a', status: 'done' }), task({ sessionId: 'b' }), task({ sessionId: 'c', status: 'todo' }), task()];
  const sessions = [session('a', null), session('b', 'd1'), session('c', null), session('x', null)];
  assert.deepEqual([...taskOnlyIds(tasks, sessions)], ['a', 'c']);
  assert.equal(taskOnlyIds(null, sessions).size, 0);
});

test('taskSessionTitle は、名前の長さに収める', () => {
  assert.equal(taskSessionTitle(' 見積もり '), '見積もり');
  assert.equal([...taskSessionTitle('あ'.repeat(50))].length, 20);
});

test('taskAction は、手順を頼むまでは「手順を作成」、頼んだあとは「作業確認」', () => {
  const linked: Session = { ...session('a', null), url: 'https://claude.ai/code/session_1', claudeCodeConnected: true };
  const unsent = session('a', null);
  const label = (t: Partial<Task>, s?: Session) => { const a = taskAction(task(t), s); return a && `${a.label}:${a.run}`; };
  assert.equal(label({ stepsState: 'none' }), '手順を作成:start');
  assert.equal(label({ stepsState: 'none' }, linked), '手順を作成:start');
  // 紐づいたセッションがあれば開くだけ。無ければ手順の作成からやり直す
  for (const [s, run] of [[linked, 'open'], [unsent, 'start']] as const) {
    for (const stepsState of ['asked', 'ready'] as const) assert.equal(label({ stepsState }, s), `作業確認:${run}`);
    for (const status of ['doing', 'review'] as const) assert.equal(label({ status }, s), `作業確認:${run}`);
  }
  assert.equal(taskAction(task({ status: 'doing' }), unsent)?.job, 'steps');
  assert.equal(label({ stepsState: 'asked' }), '手順を作成:start'); // 担当が消えた
  assert.equal(label({ status: 'doing' }), '作業開始:start');
  assert.equal(label({ status: 'done' }, linked), null);
});

test('otherAction は、TODO か、セッションが紐づいていないタスクの作業を頼む', () => {
  const linked: Session = { ...session('a', null), url: 'https://claude.ai/chat/1' };
  const pick = (t: Partial<Task>, s?: Session) => { const a = otherAction(task(t), s); return a && `${a.label}:${a.job}`; };
  assert.equal(pick({ stepsState: 'none' }), '作業開始:work');
  assert.equal(pick({ stepsState: 'asked' }, session('a', null)), '作業開始:work');
  assert.equal(pick({ status: 'doing' }, session('a', null)), '作業開始:work');
  assert.equal(pick({ stepsState: 'ready' }, linked), '作業開始:work');
  assert.equal(pick({ status: 'doing' }, linked), null);
  assert.equal(pick({ status: 'done' }, session('a', null)), null);
});

test('種別でセッションの種類が決まり、始まっているセッションはその種類のまま', () => {
  const kinds = (['research', 'work', 'build'] as const).map((kind) => targetKind(task({ kind }), undefined));
  assert.deepEqual(kinds, ['chat', 'cowork', 'code']);
  const chat: Session = { ...session('a', null), url: 'https://claude.ai/chat/1' };
  assert.equal(targetKind(task(), chat), 'chat');
  assert.equal(targetKind(task(), { ...session('a', null), kind: 'chat' }), 'code'); // まだ始まっていなければ、種別に合わせる
});

test('チャット・Cowork への指示には、受け取れない形も、紐づけの目印も書かない', () => {
  const p = taskPrompt(task({ kind: 'research' }), 'steps', { kind: 'chat', token: 'abcd1234' });
  assert.ok(!p.includes('<手順>') && !p.includes('company-link') && findLinkToken(p) === null);
  assert.ok(!taskPrompt(task(), 'work', { kind: 'cowork' }).includes('[作業完了]'));
});

test('taskPrompt は、Code には参照資料の保存場所を、ほかには添付してもらう名前を書く', () => {
  const files = [{ id: 'f', name: '見積もり.pdf', size: 1, path: '/files/t/f.pdf' }];
  assert.ok(taskPrompt(task({ files }), 'work', { kind: 'code' }).includes('- 見積もり.pdf：/files/t/f.pdf'));
  const chat = taskPrompt(task({ files }), 'work', { kind: 'chat' });
  assert.ok(chat.includes('- 見積もり.pdf') && chat.includes('添付してください') && !chat.includes('/files/'));
  assert.ok(!taskPrompt(task(), 'work', { kind: 'code' }).includes('参照資料'));
});

test('stepsFromReply は、最後のコードブロックが番号付きの手順のときだけ受け取る', () => {
  assert.equal(stepsFromReply('まとめました。\n```\n1. 調べる\n2. 比べる\n```\nどうぞ'), '1. 調べる\n2. 比べる');
  assert.equal(stepsFromReply('```text\n1. 古い\n```\n直しました\n```markdown\n1. 新しい\n```'), '1. 新しい');
  assert.equal(stepsFromReply('対象はどの会社ですか？\n1. A社\n2. B社'), null);
  assert.equal(stepsFromReply('```bash\nnpm test\n```'), null);
});

test('stepsPasted は、チャット・Cowork で頼んだ手順を待つあいだに、手順を書き換えたとき', () => {
  const chat: Session = { ...session('a', null), url: 'https://claude.ai/chat/1' };
  const before = task({ kind: 'research', steps: 'おおまか', stepsState: 'asked' });
  const after = { steps: '1. 調べる' };
  assert.equal(stepsPasted(before, after, chat), true);
  assert.equal(stepsPasted(before, { steps: 'おおまか' }, chat), false);
  assert.equal(stepsPasted(before, { steps: ' ' }, chat), false);
  assert.equal(stepsPasted(before, { title: '別名' }, chat), false);
  assert.equal(stepsPasted(before, { ...after, status: 'doing' }, chat), false);
  assert.equal(stepsPasted({ ...before, stepsState: 'none' }, after, chat), false); // まだ頼んでいない
  assert.equal(stepsPasted(before, after, { ...session('a', null), kind: 'chat' }), false); // まだ送信していない
  assert.equal(stepsPasted({ ...before, kind: 'build' }, after, { ...chat, url: 'https://claude.ai/code/session_1' }), false);
});

test('kindOfUrl は、セッションの URL に合う種別。合うものが無ければ null', () => {
  assert.equal(kindOfUrl('https://claude.ai/chat/1'), 'research');
  assert.equal(kindOfUrl('https://claude.ai/cowork/1'), 'work');
  assert.equal(kindOfUrl('https://claude.ai/code/session_1'), 'build');
  assert.equal(kindOfUrl('https://claude.ai/scheduled-task/1'), null);
});

test('canLinkUrl は、完了しておらず、セッションがまだ紐づいていないタスクだけ', () => {
  const linked: Session = { ...session('a', null), url: 'https://claude.ai/chat/1' };
  assert.equal(canLinkUrl(task(), undefined), true);
  assert.equal(canLinkUrl(task({ status: 'doing' }), session('a', null)), true);
  assert.equal(canLinkUrl(task(), linked), false);
  assert.equal(canLinkUrl(task({ status: 'done' }), undefined), false);
});
