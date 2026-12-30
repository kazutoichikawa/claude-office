import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { lastAssistantText } from '@/domain/claudeCodeOutput';

/** フックの transcript_path（~/.claude/projects の下だけ）から最後の返答を読む */
export async function readTranscriptReply(p: unknown): Promise<string | null> {
  if (typeof p !== 'string') return null;
  const root = path.join(homedir(), '.claude', 'projects') + path.sep;
  const file = path.resolve(p);
  if (!file.startsWith(root) || !file.endsWith('.jsonl')) return null;
  try {
    return lastAssistantText(await readFile(file, 'utf8'));
  } catch {
    return null;
  }
}
