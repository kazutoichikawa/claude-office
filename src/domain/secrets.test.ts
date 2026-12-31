import assert from 'node:assert/strict';
import { test } from 'node:test';
import { errorForLog } from '@/domain/secrets';

test('errorForLog: DB のエラーは、SQL と値を除いて理由だけにする', () => {
  const db = Object.assign(new Error('Failed query: select 1\nparams: himitsu'), { query: 'select 1', params: ['himitsu'], cause: new Error('connection refused') });
  assert.equal(errorForLog(db), 'DB のエラー: connection refused');
  assert.equal(errorForLog(Object.assign(new Error('x himitsu'), { query: 'q', params: [] })), 'DB のエラー: 不明');
  const other = new Error('ふつうのエラー');
  assert.equal(errorForLog(other), other);
});
