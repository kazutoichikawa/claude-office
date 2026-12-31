/** Claude Code の会話記録（transcript の jsonl）を読む */

/** 会話記録（jsonl）の、最後の Claude の返答（文字の部分）。無ければ null */
export function lastAssistantText(jsonl: string): string | null {
  const lines = jsonl.split('\n');
  for (let i = lines.length - 1; i >= 0; i--) {
    let m: { type?: unknown; message?: { content?: unknown } };
    try {
      m = JSON.parse(lines[i]);
    } catch {
      continue;
    }
    if (m?.type !== 'assistant' || !Array.isArray(m.message?.content)) continue;
    const texts = (m.message.content as { type?: unknown; text?: unknown }[])
      .filter((c) => c?.type === 'text' && typeof c.text === 'string')
      .map((c) => c.text as string);
    if (texts.length) return texts.join('\n');
  }
  return null;
}
