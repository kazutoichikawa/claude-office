import { mkdir, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import type { Context } from 'koa';
import { taskFileExt } from '@/domain/taskFiles';

/** 参照資料の置き場所。タスクごとにフォルダを分ける */
const ROOT = path.join(homedir(), 'Library/Application Support/Claude Office/task-files');

/** 保存先。フォルダの外に書かないよう、ファイル名には利用者の付けた名前を使わず、ID と拡張子だけにする */
export const taskFilePath = (f: { id: string; taskId: string; name: string }): string =>
  path.join(ROOT, f.taskId, `${f.id}.${taskFileExt(f.name) ?? 'bin'}`);

export async function writeTaskFile(file: string, data: Buffer): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  await writeFile(file, data, { mode: 0o600, flag: 'wx' });
}

export const removeTaskFile = (file: string): Promise<void> => rm(file, { force: true });
/** タスクの資料をフォルダごと消す（taskId は DB にあったものだけを渡す） */
export const removeTaskFolder = (taskId: string): Promise<void> => rm(path.join(ROOT, taskId), { recursive: true, force: true });

/** 本文をそのまま読む。limit を超えたら、そこで溜めるのをやめて null */
export function readBinary(ctx: Context, limit: number): Promise<Buffer | null> {
  if (Number(ctx.get('content-length')) > limit) return Promise.resolve(null);
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    const onData = (chunk: Buffer) => {
      size += chunk.length;
      if (size <= limit) return void chunks.push(chunk);
      ctx.req.off('data', onData);
      ctx.req.pause();
      resolve(null);
    };
    ctx.req.on('data', onData);
    ctx.req.once('end', () => resolve(Buffer.concat(chunks)));
    ctx.req.once('error', reject);
    ctx.req.once('aborted', () => reject(new Error('アップロードが途中で切れました')));
  });
}
