import * as repo from '@server/repository';
import { nameFromPrompt } from '@/domain/sessionState';
import type { Session } from '@/domain/types';

/** 送信された「〇〇として作業を始めます」の〇〇を、セッション名にする。読めないか、同じ名前なら何もせず null */
export async function renameByPrompt(session: Session, prompt: unknown): Promise<Session | null> {
  const department = session.departmentId ? (await repo.listDepartments()).find((d) => d.id === session.departmentId)?.name : undefined;
  const name = nameFromPrompt(prompt, department);
  return name && name !== session.title ? repo.renameSession(session.id, name) : null;
}
