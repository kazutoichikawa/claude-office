import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { missingItems, type DesktopItem } from '@/domain/desktopSync';
import { sessionKindOf, sessionOpenUrl } from '@/domain/sessionState';

// 本物のデータに触れないよう、一時フォルダの DB で確かめる
const dir = mkdtempSync(path.join(tmpdir(), 'claude-office-link-'));
process.env.DB_FILE = path.join(dir, 'test.db');
execFileSync(process.execPath, ['--import', 'tsx', 'server/migrate.ts'], { stdio: 'pipe' });
const repo = await import('@server/repository');
const { linkUrl } = await import('@server/lib/linkUrl');
const { linkTaskUrl } = await import('@server/lib/linkTaskUrl');
const { sqlite } = await import('@server/db/client');
after(() => {
  sqlite.close();
  rmSync(dir, { recursive: true, force: true });
});

const CODE = '11111111-2222-4333-8444-555555555555';
const make = (title: string, url?: string) => repo.createSession({ title, color: '#4aa3df', departmentId: null, url });

test('linkUrl は、動いている Code の Claude を別のセッションに付け替え、URL の種類に合わせる', async () => {
  const a = await make('A');
  await repo.completeCodeLink(a.id, { claudeCodeSessionId: CODE, claudeDesktopSessionId: 'local_1', url: `claude://resume?session=${CODE}`, status: 'processing' });
  for (const [url, kind] of [
    ['https://claude.ai/chat/c-1', 'chat'],
    ['https://claude.ai/cowork/cse_01A', 'cowork'],
    ['https://claude.ai/scheduled-task/trig_01A', 'scheduler'],
    ['https://claude.ai/code/session_01A', 'code'],
  ]) {
    const s = await linkUrl(a.id, url);
    assert.ok(typeof s !== 'string');
    assert.equal(sessionKindOf(s), kind);
    assert.equal(sessionOpenUrl(s), url.replace('https://', 'claude://'));
    assert.deepEqual([s.title, s.status, s.claudeCodeConnected, s.claudeCodeSessionId], ['A', 'idle', false, undefined]);
  }
  assert.equal(await repo.findSessionByClaudeCodeSessionId(CODE), null); // 前のセッションのフックは、もうこの Claude を動かさない
});

test('linkUrl は、未配属の Claude の URL なら引き継ぎ、仕事のある Claude の URL なら断る', async () => {
  const b = await make('B', 'https://claude.ai/chat/b');
  const free = await make('空き', 'https://claude.ai/chat/free');
  const s = await linkUrl(b.id, 'https://claude.ai/chat/free');
  assert.ok(typeof s !== 'string' && s.id === b.id);
  assert.equal(await repo.getSession(free.id), null);

  const busy = await make('仕事中', 'https://claude.ai/chat/busy');
  const task = await repo.createTask({ title: 'T', kind: 'research', status: 'todo', startDate: null, endDate: null, sessionId: busy.id, refUrl: '', meeting: '', minutes: null, steps: '' });
  assert.equal(await linkUrl(b.id, 'https://claude.ai/chat/busy'), 'taken');
  assert.equal((await repo.getSession(b.id))?.url, 'https://claude.ai/chat/free');

  // タスクの担当も付け替えられる
  assert.ok(task && typeof task !== 'string');
  const again = await linkTaskUrl(task, 'https://claude.ai/cowork/cse_01B');
  assert.ok(typeof again !== 'string' && again.id === busy.id && sessionKindOf(again) === 'cowork');
});

test('付け替えた前のセッションは、同期で足し直さない。この Mac の Code だけは戻ってくる', async () => {
  const c = await make('C');
  const code = '22222222-2222-4333-8444-555555555555';
  await repo.completeCodeLink(c.id, { claudeCodeSessionId: code, claudeDesktopSessionId: 'local_2', url: 'claude://code/continue?session=local_2', status: 'idle' });
  const chat = '33333333-2222-4333-8444-555555555555';
  for (const path of [`chat/${chat}`, 'cowork/cse_01C', 'scheduled-task/trig_01C', 'code/session_01C', 'chat/last']) await linkUrl(c.id, `https://claude.ai/${path}`);

  const now = Date.now();
  const item = (id: string, path: string): DesktopItem => ({ id, title: id, url: `https://claude.ai/${path}`, kind: null, activeAt: now });
  const items: DesktopItem[] = [
    { ...item('local_2', ''), url: 'claude://code/continue?session=local_2', code: { claudeCodeSessionId: code, cwd: null } } as DesktopItem,
    item(chat, `chat/${chat}`), item('cse_01C', 'cowork/cse_01C'), item('trig_01C', 'scheduled-task/trig_01C'), item('session_01C', 'code/session_01C'),
  ];
  const known = { urls: (await repo.listSessions()).flatMap((s) => s.url ?? []), ids: [], dismissed: await repo.listDismissed() };
  assert.deepEqual(missingItems(items, known, now).map((i) => i.id), ['local_2']);
});
