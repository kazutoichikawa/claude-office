import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkTaskFile, opensInBrowser, sizeLabel, TASK_FILE_MAX_BYTES, taskFileExt } from '@/domain/taskFiles';

test('checkTaskFile は、対応する形式だけを、上限の大きさまで受け付ける', () => {
  assert.deepEqual(checkTaskFile('見積もり.PDF', TASK_FILE_MAX_BYTES), { ok: true, value: '見積もり.PDF' });
  assert.equal(checkTaskFile('a.pdf', TASK_FILE_MAX_BYTES + 1).ok, false);
  assert.equal(checkTaskFile('a.pdf', 0).ok, false);
  for (const name of ['a.exe', 'a.svg', 'a.html', 'pdf', 'a.constructor', '', undefined]) assert.equal(checkTaskFile(name, 1).ok, false, String(name));
});

test('checkTaskFile は、名前からフォルダの区切りと改行を除き、分かれた濁点をまとめる', () => {
  assert.deepEqual(checkTaskFile('../../a\n.txt', 1), { ok: true, value: '....a.txt' });
  assert.deepEqual(checkTaskFile('か\u3099.md', 1), { ok: true, value: 'が.md' });
});

test('拡張子・開き方・大きさの表示', () => {
  assert.equal(taskFileExt('a.b.XLSX'), 'xlsx');
  assert.equal(opensInBrowser('a.png'), true);
  assert.equal(opensInBrowser('a.docx'), false);
  assert.deepEqual([10, 820 * 1024, 1.5 * 1024 * 1024].map(sizeLabel), ['1KB', '820KB', '1.5MB']);
});
