import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isLocalAccess, isOpenRoute } from '@/domain/localAccess';

const mac = { remoteAddress: '::1', host: 'localhost:8787' };

test('isLocalAccess: この Mac の画面・フック・MCP は通す', () => {
  assert.equal(isLocalAccess(mac), true);
  assert.equal(isLocalAccess({ remoteAddress: '127.0.0.1', host: '127.0.0.1:8787' }), true);
  assert.equal(isLocalAccess({ remoteAddress: '::ffff:127.0.0.1', host: '[::1]:8787' }), true);
  assert.equal(isLocalAccess({ ...mac, host: 'localhost:5273', origin: 'http://localhost:5273' }), true);
});

test('isLocalAccess: ほかの端末・よその名前・よそのサイトは断る', () => {
  assert.equal(isLocalAccess({ ...mac, remoteAddress: '192.168.1.5' }), false);
  assert.equal(isLocalAccess({ ...mac, remoteAddress: undefined }), false);
  assert.equal(isLocalAccess({ ...mac, host: '192.168.1.2:5273' }), false);
  assert.equal(isLocalAccess({ ...mac, host: 'localhost.example.com' }), false);
  assert.equal(isLocalAccess({ ...mac, host: undefined }), false);
  assert.equal(isLocalAccess({ ...mac, origin: 'https://example.com' }), false);
  assert.equal(isLocalAccess({ ...mac, origin: 'null' }), false);
});

test('isLocalAccess: この Mac の別のポートのページ（ほかの開発サーバーなど）は断る', () => {
  assert.equal(isLocalAccess({ ...mac, host: 'localhost:5273', origin: 'http://localhost:3000' }), false);
  assert.equal(isLocalAccess({ ...mac, origin: 'http://localhost:5273' }), false);
  assert.equal(isLocalAccess({ ...mac, host: 'localhost:5273', origin: 'http://127.0.0.1:5273' }), false);
});

test('isOpenRoute: 鍵が無くても使えるのは、死活の確認・タスクの追加・工程の Webhook だけ', () => {
  assert.equal(isOpenRoute('GET', '/api/health'), true);
  assert.equal(isOpenRoute('POST', '/api/tasks'), true);
  assert.equal(isOpenRoute('POST', '/api/flow/hook/abc123'), true);
  for (const [method, path] of [
    ['GET', '/api/tasks'], ['DELETE', '/api/tasks/1'], ['POST', '/api/tasks/1/start'], ['POST', '/api/tasks/'], ['POST', '/api/hooks'],
    ['PUT', '/api/departments/x/flow'], ['POST', '/api/departments/x/flow/run'], ['POST', '/api/flow/hook/a/b'], ['POST', '/api/flow/hook/'], ['GET', '/api/sessions'],
  ]) assert.equal(isOpenRoute(method, path), false, `${method} ${path}`);
});
