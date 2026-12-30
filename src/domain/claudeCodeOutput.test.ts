/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lastAssistantText, parseResultLine } from '@/domain/claudeCodeOutput';

test('parseResultLine picks the result message from stream-json output', () => {
  assert.equal(parseResultLine('{"type":"assistant","message":{}}'), null);
  assert.equal(parseResultLine('not json'), null);
  assert.deepEqual(
    parseResultLine('{"type":"result","subtype":"success","is_error":false,"result":"完了しました","permission_denials":[{"tool_name":"Write"}]}'),
    { isError: false, text: '完了しました', permissionDenials: [{ tool_name: 'Write' }] },
  );
  assert.deepEqual(parseResultLine('{"type":"result","subtype":"error_max_turns","is_error":true}'), {
    isError: true,
    text: '',
    permissionDenials: [],
  });
});

test('lastAssistantText returns the text of the last assistant message in a transcript', () => {
  const jsonl = [
    '{"type":"user","message":{"role":"user","content":"hi"}}',
    '{"type":"assistant","message":{"role":"assistant","content":[{"type":"text","text":"一つ目"}]}}',
    '{"type":"assistant","message":{"role":"assistant","content":[{"type":"tool_use","name":"Bash"}]}}',
    '{"type":"user","message":{"role":"user","content":[{"type":"tool_result"}]}}',
    '{"type":"assistant","message":{"role":"assistant","content":[{"type":"text","text":"最後"},{"type":"text","text":"の返答"}]}}',
    'broken line',
    '',
  ].join('\n');
  assert.equal(lastAssistantText(jsonl), '最後\nの返答');
  assert.equal(lastAssistantText('{"type":"user"}'), null);
});
