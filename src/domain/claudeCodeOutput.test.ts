/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lastAssistantText } from '@/domain/claudeCodeOutput';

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
