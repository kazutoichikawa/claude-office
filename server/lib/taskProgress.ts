import * as repo from '@server/repository';
import { publish } from '@server/lib/liveEvents';
import { readTranscriptReply } from '@server/lib/transcript';
import { progressFromReply } from '@/domain/taskWork';

/** タスクの Claude の返答が終わったとき：書かれた手順をタスクに保存して TODO へ、作業が終わっていればレビュー中へ進める */
export async function advanceTasks(sessionId: string, h: { hook_event_name?: unknown; last_assistant_message?: unknown; transcript_path?: unknown }): Promise<void> {
  if (h.hook_event_name !== 'Stop') return;
  const waiting = (await repo.listSessionTasks(sessionId)).filter((t) => t.status === 'backlog' || t.status === 'doing');
  if (!waiting.length) return; // タスクの Claude でなければ、返答は読まない
  const reply = typeof h.last_assistant_message === 'string' ? h.last_assistant_message : await readTranscriptReply(h.transcript_path);
  for (const task of waiting) {
    // 指示にはタスク名が入るが返答には入らないので、いくつも受け持っているときは、進められる最初の1つだけにする
    const change = reply ? progressFromReply(task.status, reply) : null;
    const updated = change ? await repo.updateTask(task.id, change) : null;
    if (!updated || updated === 'no-parent') continue;
    publish({ type: 'task-updated', task: updated });
    return;
  }
}
