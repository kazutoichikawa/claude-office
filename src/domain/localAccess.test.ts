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

test('isOpenRoute: 鍵が無くても使えるのは、死活の確認と、MCP が使うものだけ', () => {
  for (const [method, path] of [
    ['GET', '/api/health'], ['POST', '/api/tasks'],
    ['GET', '/api/departments'], ['GET', '/api/sessions'], ['POST', '/api/sessions'], ['DELETE', '/api/sessions/3f0c-1'],
    ['GET', '/api/tasks'], ['PUT', '/api/tasks/3f0c-1/status'],
  ]) assert.equal(isOpenRoute(method, path), true, `${method} ${path}`);
  for (const [method, path] of [
    ['PATCH', '/api/tasks/1'], ['PUT', '/api/tasks/1/claude-session'], ['PUT', '/api/tasks/1/x/status'], ['PUT', '/api/tasks//status'], ['DELETE', '/api/tasks/1'], ['POST', '/api/tasks/1/start'], ['POST', '/api/tasks/'], ['POST', '/api/hooks'],
    ['PUT', '/api/departments/x/claude-project'], ['DELETE', '/api/departments/1'], ['POST', '/api/departments'],
    ['POST', '/api/sessions/sync'], ['PATCH', '/api/sessions/1'], ['PUT', '/api/sessions/1/department'], ['POST', '/api/sessions/1/read'],
    ['DELETE', '/api/sessions'], ['DELETE', '/api/sessions/'], ['DELETE', '/api/sessions/1/department'],
  ]) assert.equal(isOpenRoute(method, path), false, `${method} ${path}`);
});
