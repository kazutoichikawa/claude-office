import assert from 'node:assert/strict';
import { test } from 'node:test';
import { firstPromptFromCache, replyFromCache } from '@/domain/chatReply';

const at = Date.parse('2026-12-30T05:00:00Z');
const message = (over: object = {}) => ({
  sender: 'assistant', stop_reason: 'end_turn', created_at: '2026-12-30T05:01:00Z',
  content: [{ type: 'thinking', thinking: 'x' }, { type: 'text', text: 'できました' }, { type: 'text', text: '以上' }], ...over,
});
const cache = (last: object) => [
  { queryKey: ['cowork-session-chats', {}], state: { data: { cse_1: { chat: 'chat-1', at: 1 } } } },
  { queryKey: ['hub_transcript', { orgUuid: 'o' }, { uuid: 'chat-1' }], state: { data: { messages: [{ sender: 'human' }, last] } } },
];

test('replyFromCache は、頼んだあとの、終わった返答の文章だけを取り出す', () => {
  assert.equal(replyFromCache(cache(message()), 'https://claude.ai/chat/chat-1', at), 'できました\n\n以上');
  assert.equal(replyFromCache(cache(message()), 'https://claude.ai/cowork/cse_1', at), 'できました\n\n以上');
  assert.equal(replyFromCache(cache(message()), 'https://claude.ai/chat/other', at), null);
  assert.equal(replyFromCache(cache(message()), 'https://claude.ai/chat/chat-1', at + 120_000), null);
  assert.equal(replyFromCache(cache(message({ stop_reason: null })), 'https://claude.ai/chat/chat-1', at), null);
  assert.equal(replyFromCache(cache(message({ sender: 'human' })), 'https://claude.ai/chat/chat-1', at), null);
  assert.equal(replyFromCache([{ queryKey: ['hub_transcript', { uuid: 'chat-1' }], state: { data: null } }], 'https://claude.ai/chat/chat-1', at), null);
});

test('firstPromptFromCache は、利用者が最初に送ったメッセージを返す', () => {
  const message = (sender: string, text: string) => ({ sender, content: [{ type: 'text', text }] });
  const queries = [
    { queryKey: ['cowork-session-chats'], state: { data: { cse_01A: { chat: 'u-1' } } } },
    { queryKey: ['hub_transcript', { uuid: 'u-1' }], state: { data: { messages: [message('human', '最初'), message('assistant', '返事'), message('human', '次')] } } },
  ];
  assert.equal(firstPromptFromCache(queries, 'https://claude.ai/chat/u-1'), '最初');
  assert.equal(firstPromptFromCache(queries, 'https://claude.ai/cowork/cse_01A'), '最初');
  assert.equal(firstPromptFromCache(queries, 'https://claude.ai/chat/u-2'), null);
});
