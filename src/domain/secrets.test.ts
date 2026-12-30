import assert from 'node:assert/strict';
import { test } from 'node:test';
import { maskUrl, withoutSecrets } from '@/domain/secrets';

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
