import * as repo from '@server/repository';
import { readDesktopQueries } from '@server/lib/desktopCache';
import { publish } from '@server/lib/liveEvents';
import { replyFromCache } from '@/domain/chatReply';
import { stepsFromReply } from '@/domain/taskWork';
import { errorForLog } from '@/domain/secrets';

/**
 * チャット・Cowork で頼んだ手順ができたら、タスクに保存する（Code はフックで受け取る。taskProgress.ts）。
 * フックが無いので、Claude Desktop の画面キャッシュに残った会話から読む。読むのは、手順を頼んだタスクの会話だけ。
 * Desktop が会話をキャッシュに残すとは限らない。残らなければ、手順を貼り付けて保存したときに、できたことにする（stepsPasted）
 */
const CHECK_EVERY_MS = 5_000;

async function check(): Promise<void> {
  const waiting = await repo.listTasksAwaitingSteps();
  if (!waiting.length) return;
  const queries = await readDesktopQueries();
  if (!queries) return;
  for (const { id, url, askedAt } of waiting) {
    const reply = replyFromCache(queries, url, askedAt.getTime());
    const steps = reply && stepsFromReply(reply);
    const task = steps ? await repo.finishSteps(id, steps) : null;
    if (task) publish({ type: 'task-updated', task });
  }
}

export function watchSteps(): void {
  const loop = async () => {
    await check().catch((e) => console.error('[task] できた手順を確かめられませんでした', errorForLog(e)));
    setTimeout(loop, CHECK_EVERY_MS);
  };
  void loop();
}
