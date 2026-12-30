/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildStepPrompt,
  detectSkillUse,
  outputDirName,
  startNodes,
  stepMode,
  successors,
  validateFlow,
  webhookInstruction,
  wouldCreateCycle,
} from '@/domain/flow';

const edges = [
  { from: 'a', to: 'b' },
  { from: 'b', to: 'c' },
  { from: 'a', to: 'd' },
];

test('wouldCreateCycle rejects self loops and loops back to an earlier step', () => {
  assert.equal(wouldCreateCycle(edges, 'c', 'a'), true);
  assert.equal(wouldCreateCycle(edges, 'b', 'b'), true);
  assert.equal(wouldCreateCycle(edges, 'd', 'c'), false);
  assert.equal(wouldCreateCycle(edges, 'c', 'd'), false);
});

test('successors and startNodes', () => {
  assert.deepEqual(successors(edges, 'a'), ['b', 'd']);
  assert.deepEqual(successors(edges, 'c'), []);
  assert.deepEqual(startNodes(['a', 'b', 'c', 'd', 'e'], edges), ['a', 'e']);
});

test('detectSkillUse reads the Skill tool and slash-command prompts', () => {
  assert.equal(detectSkillUse({ hook_event_name: 'PreToolUse', tool_name: 'Skill', tool_input: { skill: 'pdf' } }), 'pdf');
  assert.equal(
    detectSkillUse({ hook_event_name: 'PreToolUse', tool_name: 'Skill', tool_input: { skill: 'superpowers:brainstorming' } }),
    'superpowers:brainstorming',
  );
  assert.equal(detectSkillUse({ hook_event_name: 'UserPromptSubmit', prompt: '/weekly-report 先週分\n詳しく' }), 'weekly-report');
  assert.equal(detectSkillUse({ hook_event_name: 'UserPromptSubmit', prompt: 'こんにちは /x' }), null);
  assert.equal(detectSkillUse({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'ls' } }), null);
  assert.equal(detectSkillUse({ hook_event_name: 'Stop' }), null);
});

test('buildStepPrompt adds args and the previous result', () => {
  assert.equal(buildStepPrompt('report', '', undefined), '/report');
  assert.equal(buildStepPrompt('report', '先週分', undefined), '/report 先週分');
  assert.equal(
    buildStepPrompt('report', '先週分', '売上は 120 万円'),
    '/report 先週分\n\n前の工程の結果：\n売上は 120 万円',
  );
});

test('outputDirName uses department, session and local time, replacing unsafe characters', () => {
  const d = new Date(2026, 10, 21, 9, 5, 7);
  assert.equal(outputDirName('企画部', 'Claude 2', d), 'outputs/企画部/Claude 2_20261121-090507');
  assert.equal(outputDirName('a/b:c', '..', d), 'outputs/a_b_c/___20261121-090507');
});

test('validateFlow accepts steps on Claude Code sessions and acyclic edges between steps', () => {
  const code = ['a', 'b', 'c'];
  const ok = validateFlow(
    { steps: [{ sessionId: 'a', skill: 'pdf', args: ' 先週分 ' }, { sessionId: 'b', skill: 'x:y' }], edges: [{ from: 'a', to: 'b' }] },
    code,
  );
  assert.deepEqual(ok, {
    ok: true,
    value: { steps: [{ sessionId: 'a', skill: 'pdf', args: '先週分' }, { sessionId: 'b', skill: 'x:y', args: '' }], edges: [{ from: 'a', to: 'b' }] },
  });
  // フローに入れられないセッション（Claude Code とも URL とも紐づいていない）
  const outside = validateFlow({ steps: [{ sessionId: 'z', skill: 'pdf' }], edges: [] }, code);
  assert.deepEqual(outside, { ok: false, error: 'フローに入れられるのは、Claude Code と連携したか、URL を紐づけたセッションだけです' });
  // スキル名の形
  assert.equal(validateFlow({ steps: [{ sessionId: 'a', skill: '/pdf' }], edges: [] }, code).ok, false);
  assert.equal(validateFlow({ steps: [{ sessionId: 'a', skill: '' }], edges: [] }, code).ok, false);
  // 同じセッションの工程が2つ
  assert.equal(validateFlow({ steps: [{ sessionId: 'a', skill: 'p' }, { sessionId: 'a', skill: 'q' }], edges: [] }, code).ok, false);
  // 工程の無いセッションへの矢印
  assert.equal(validateFlow({ steps: [{ sessionId: 'a', skill: 'p' }], edges: [{ from: 'a', to: 'b' }] }, code).ok, false);
  // 輪
  const loop = validateFlow(
    { steps: [{ sessionId: 'a', skill: 'p' }, { sessionId: 'b', skill: 'q' }], edges: [{ from: 'a', to: 'b' }, { from: 'b', to: 'a' }] },
    code,
  );
  assert.equal(loop.ok, false);
  // 同じ矢印が2本 → 1本にまとめる
  const dup = validateFlow(
    { steps: [{ sessionId: 'a', skill: 'p' }, { sessionId: 'b', skill: 'q' }], edges: [{ from: 'a', to: 'b' }, { from: 'a', to: 'b' }] },
    code,
  );
  assert.deepEqual(dup.ok && dup.value.edges, [{ from: 'a', to: 'b' }]);
  assert.equal(validateFlow(null, code).ok, false);
});

test('stepMode: Claude Code sessions run automatically, sessions with a URL wait for approval', () => {
  assert.equal(stepMode({ claudeCodeSessionId: 'x', claudeCodeCwd: '/p' }), 'auto');
  assert.equal(stepMode({ claudeCodeSessionId: 'x', claudeCodeCwd: '/p', url: 'https://claude.ai/chat/a' }), 'auto');
  assert.equal(stepMode({ url: 'https://claude.ai/cowork/a' }), 'approval');
  assert.equal(stepMode({ claudeCodeSessionId: 'x', url: 'https://claude.ai/chat/a' }), 'approval');
  assert.equal(stepMode({ claudeCodeSessionId: 'x' }), null);
  assert.equal(stepMode({}), null);
});

test('buildStepPrompt appends the webhook instruction when a URL is given', () => {
  const url = 'http://192.168.1.2:8787/api/flow/hook/abc';
  const p = buildStepPrompt('report', '', '前の結果', url);
  assert.ok(p.startsWith('/report\n\n前の工程の結果：\n前の結果\n\n'));
  assert.ok(p.endsWith(webhookInstruction(url)));
  assert.match(webhookInstruction(url), /curl -X POST 'http:\/\/192\.168\.1\.2:8787\/api\/flow\/hook\/abc'/);
});
