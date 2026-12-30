import * as repo from '@server/repository';
import { canJoinFlow } from '@/domain/flow';

/** その部署でフローに入れられるセッション（スキルの候補にも使う） */
export const flowSessionsOf = async (departmentId: string) =>
  (await repo.listSessions()).filter((s) => s.departmentId === departmentId && canJoinFlow(s));
