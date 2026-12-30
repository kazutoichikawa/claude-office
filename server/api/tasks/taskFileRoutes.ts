import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import type { RouterContext } from '@koa/router';
import * as repo from '@server/repository';
import { sendError, sendJson } from '@server/lib/http';
import { readBinary, removeTaskFile, taskFilePath, writeTaskFile } from '@server/lib/taskFiles';
import { checkTaskFile, opensInBrowser, TASK_FILE_MAX_BYTES, TASK_FILES_MAX, taskFileType } from '@/domain/taskFiles';

/** POST /api/tasks/:id/files?name=… — 参照資料を1つ足す。本文はファイルそのもの（application/octet-stream） */
export async function addTaskFile(ctx: RouterContext): Promise<void> {
  // この形式に限ると、よそのサイトからは送れない（ブラウザが先に許可を確かめ、このサーバーは許可を返さない）
  if (!ctx.is('application/octet-stream')) return sendError(ctx, 415, 'application/octet-stream で送ってください');
  const named = checkTaskFile(ctx.query.name, 1);
  if (!named.ok) return sendError(ctx, 400, named.error);
  const task = await repo.getTask(ctx.params.id);
  if (!task) return sendError(ctx, 404, 'タスクが見つかりません');
  const data = await readBinary(ctx, TASK_FILE_MAX_BYTES);
  const check = checkTaskFile(named.value, data ? data.length : TASK_FILE_MAX_BYTES + 1);
  if (!check.ok || !data) return sendError(ctx, data ? 400 : 413, check.ok ? '' : check.error);

  const row = { id: crypto.randomUUID(), taskId: task.id, name: named.value, size: data.length };
  const file = taskFilePath(row);
  await writeTaskFile(file, data);
  const res = await repo.addTaskFile(row).catch(async (e: unknown) => {
    await removeTaskFile(file);
    throw e;
  });
  if (typeof res !== 'string') return sendJson(ctx, 201, res);
  await removeTaskFile(file);
  if (res === 'full') return sendError(ctx, 409, `参照資料は1つのタスクに${TASK_FILES_MAX}個までです`);
  sendError(ctx, 404, 'タスクが見つかりません');
}

/** GET /api/tasks/:id/files/:fileId — 参照資料を開く（PDF・画像・文字はそのまま表示、ほかはダウンロード） */
export async function getTaskFile(ctx: RouterContext): Promise<void> {
  const file = await repo.getTaskFile(ctx.params.id, ctx.params.fileId);
  const info = file && (await stat(file.path).catch(() => null));
  if (!file || !info) return sendError(ctx, 404, '参照資料が見つかりません');
  ctx.set('Content-Disposition', `${opensInBrowser(file.name) ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(file.name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}`);
  ctx.set('X-Content-Type-Options', 'nosniff');
  ctx.set('Content-Type', taskFileType(file.name));
  ctx.length = info.size;
  ctx.body = createReadStream(file.path);
}

/** DELETE /api/tasks/:id/files/:fileId — 参照資料を消す */
export async function deleteTaskFile(ctx: RouterContext): Promise<void> {
  const file = await repo.deleteTaskFile(ctx.params.id, ctx.params.fileId);
  if (!file) return sendError(ctx, 404, '参照資料が見つかりません');
  await removeTaskFile(file.path);
  ctx.status = 204;
}
