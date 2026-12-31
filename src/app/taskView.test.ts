import assert from 'node:assert/strict';
import { test } from 'node:test';
import { keepTaskPlace, readTaskScale, taskPlace } from '@/app/taskView';

test('readTaskScale は、知らない値を週にする', () => {
  assert.equal(readTaskScale('month'), 'month');
  for (const v of ['week', 'day', null, undefined]) assert.equal(readTaskScale(v), 'week');
});

test('taskPlace は、見ていたところを返し、日付が変わったら今日の前の日に戻す', () => {
  assert.deepEqual(taskPlace(100), { left: 99, top: 0, today: 100 });
  keepTaskPlace({ left: 130.5, top: 40, today: 100 });
  assert.deepEqual(taskPlace(100), { left: 130.5, top: 40, today: 100 });
  assert.deepEqual(taskPlace(101), { left: 100, top: 40, today: 101 });
});
