import assert from 'node:assert/strict';
import { test } from 'node:test';
import { COLUMN_MIN, COLUMNS, fitColumns } from '@/app/taskColumns';

test('fitColumns は、枠に収まるようにタスク、エピックの順に縮め、最小の幅は残す', () => {
  assert.deepEqual(fitColumns(COLUMNS, 1200, true), COLUMNS);
  assert.deepEqual(fitColumns(COLUMNS, 0, true), COLUMNS); // まだ測れていない
  assert.deepEqual(fitColumns({ epic: 200, task: 400 }, 524, true), { epic: 200, task: 300 });
  assert.deepEqual(fitColumns({ epic: 600, task: 400 }, 524, true), { epic: 500 - COLUMN_MIN, task: COLUMN_MIN });
  assert.deepEqual(fitColumns({ epic: 0, task: -50 }, 524, true), { epic: COLUMN_MIN, task: COLUMN_MIN });
  assert.deepEqual(fitColumns({ epic: 200, task: 600 }, 524, false), { epic: 0, task: 500 });
});
