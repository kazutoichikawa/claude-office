import type { RouterContext } from '@koa/router';
import { readdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { seenSkills } from '@server/lib/flowRunner';
import { codeSessionsOf } from '@server/api/flow/flowSessions';

/** GET /api/departments/:id/skills — スキルの候補：~/.claude/skills、部署のセッションの作業フォルダの .claude/skills、フックで使われたスキル */
export async function listDepartmentSkills(ctx: RouterContext): Promise<void> {
  const dirs = [path.join(homedir(), '.claude', 'skills')];
  for (const s of await codeSessionsOf(ctx.params.id)) {
    if (s.claudeCodeCwd) dirs.push(path.join(s.claudeCodeCwd, '.claude', 'skills'));
  }
  const names = new Set(seenSkills);
  for (const dir of new Set(dirs)) {
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const e of entries) if (e.isDirectory() && !e.name.startsWith('.')) names.add(e.name);
  }
  ctx.body = [...names].sort();
}
