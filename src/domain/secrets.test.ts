import assert from 'node:assert/strict';
import { test } from 'node:test';
import { errorForLog, maskUrl, withoutSecrets } from '@/domain/secrets';

test('withoutSecrets: DB と Jira の秘密だけを除き、元は変えない', () => {
  const env = { PATH: '/bin', HOME: '/Users/a', DATABASE_URL: 'x', JIRA_API_TOKEN: 'y' };
  assert.deepEqual(withoutSecrets(env), { PATH: '/bin', HOME: '/Users/a' });
  assert.equal(env.DATABASE_URL, 'x');
});

test('maskUrl: Webhook のトークンを伏せ、ほかの URL はそのまま', () => {
  assert.equal(maskUrl('/api/flow/hook/abc123'), '/api/flow/hook/****');
  assert.equal(maskUrl('/api/flow/hook/abc123?x=1'), '/api/flow/hook/****?x=1');
  assert.equal(maskUrl('/API/Flow/Hook/abc123/'), '/API/Flow/Hook/****/');
  assert.equal(maskUrl('/api/hooks?host_session=local_1'), '/api/hooks?host_session=local_1');
});

test('errorForLog: DB のエラーは、SQL と値を除いて理由だけにする', () => {
  const db = Object.assign(new Error('Failed query: select 1\nparams: himitsu'), { query: 'select 1', params: ['himitsu'], cause: new Error('connection refused') });
  assert.equal(errorForLog(db), 'DB のエラー: connection refused');
  assert.equal(errorForLog(Object.assign(new Error('x himitsu'), { query: 'q', params: [] })), 'DB のエラー: 不明');
  const other = new Error('ふつうのエラー');
  assert.equal(errorForLog(other), other);
});
