import * as repo from '../../repository';
import { stepMode } from '../../../src/domain/flow';

/** その部署でフローに入れられるセッション（Code は自動、URL のあるセッションは承認で動かす） */
export const flowSessionsOf = async (departmentId: string) =>
  (await repo.listSessions()).filter((s) => s.departmentId === departmentId && stepMode(s) !== null);

/** その部署で Claude Code と連携済み（作業フォルダも分かっている）のセッション（スキルの候補に使う） */
export const codeSessionsOf = async (departmentId: string) =>
  (await repo.listSessions()).filter((s) => s.departmentId === departmentId && s.claudeCodeSessionId && s.claudeCodeCwd);
