import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dayInfo, monthStart, resized, spanLabel, toDay, todayOf, toIso, validateTaskInput } from '@/domain/taskPlan';

test('日付は通し番号と行き来でき、年や月をまたいでもずれない', () => {
  for (const iso of ['2026-12-31', '2027-01-01', '2028-02-29']) assert.equal(toIso(toDay(iso)), iso);
  assert.equal(toDay('2027-01-01') - toDay('2026-12-31'), 1);
  assert.equal(toIso(todayOf(new Date(2026, 11, 30, 0, 5))), '2026-12-30');
  assert.equal(toIso(todayOf(new Date(2026, 11, 30, 23, 55))), '2026-12-30');
  assert.equal(toIso(monthStart(toDay('2026-12-30'))), '2026-12-01');
  assert.equal(dayInfo(toDay('2026-12-30')).weekday, 3);
  assert.equal(spanLabel(toDay('2026-12-30'), toDay('2027-01-03')), '12/30 – 1/3');
});

test('resized は、反対の端を越えない', () => {
  assert.deepEqual(resized({ start: 3, end: 5 }, 'start', 9), { start: 5, end: 5 });
  assert.deepEqual(resized({ start: 3, end: 5 }, 'end', 1), { start: 3, end: 3 });
  assert.deepEqual(resized({ start: 3, end: 5 }, 'end', 8), { start: 3, end: 8 });
});

test('validateTaskInput は、作成では既定値を補い、編集では送られた項目だけを返す', () => {
  assert.deepEqual(validateTaskInput({ title: ' 見積もり ', kind: 'research' }, false), {
    ok: true,
    value: { title: '見積もり', kind: 'research', status: 'backlog', startDate: null, endDate: null, refUrl: '', meeting: '', minutes: null, steps: '', sessionId: null },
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
