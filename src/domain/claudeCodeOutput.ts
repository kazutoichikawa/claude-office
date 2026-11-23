/** Claude Code の出力（stream-json）と会話記録（transcript の jsonl）を読む */

export interface StepResult {
  isError: boolean;
  /** 最後の返答 */
  text: string;
  /** 許可されておらず断った操作 */
  permissionDenials: unknown[];
}

/** `claude -p --output-format stream-json` の1行が最終結果（type: result）なら、その中身。それ以外は null */
export function parseResultLine(line: string): StepResult | null {
  let m: { type?: unknown; is_error?: unknown; result?: unknown; permission_denials?: unknown };
  try {
    m = JSON.parse(line);
  } catch {
    return null;
  }
  if (m?.type !== 'result') return null;
  return {
    isError: m.is_error === true,
    text: typeof m.result === 'string' ? m.result : '',
    permissionDenials: Array.isArray(m.permission_denials) ? m.permission_denials : [],
  };
}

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
