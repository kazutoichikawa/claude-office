import type { TaskFile } from '@/domain/types';
import { sizeLabel, TASK_FILE_ACCEPT, TASK_FILE_MAX_BYTES, TASK_FILES_MAX } from '@/domain/taskFiles';

/** 一覧の1行。href があれば、名前を押して開ける（まだ送っていないものには無い） */
export interface FileRow {
  key: string;
  name: string;
  size: number;
  href?: string;
  remove(): void;
}

export const taskFileUrl = (taskId: string, file: TaskFile): string =>
  `${(import.meta.env.VITE_API_BASE as string | undefined) ?? '/api'}/tasks/${encodeURIComponent(taskId)}/files/${encodeURIComponent(file.id)}`;

/** タスクの参照資料の欄（選ぶボタンと一覧）。ドラッグ＆ドロップは、フォーム全体で受ける（TaskDialog） */
export function TaskFiles({ rows, busy, note, onPick }: { rows: FileRow[]; busy: boolean; note: string; onPick: (files: File[]) => void }) {
  const full = rows.length >= TASK_FILES_MAX;
  return (
    <fieldset className="dkinds">
      <legend className="dfieldname">参照資料</legend>
      {rows.length ? (
        <ul className="tkfiles">
          {rows.map((f) => (
            <li key={f.key}>
              {f.href ? (
                <a href={f.href} target="_blank" rel="noreferrer">
                  {f.name}
                </a>
              ) : (
                <span>{f.name}</span>
              )}
              <small>{sizeLabel(f.size)}</small>
              <button type="button" className="tkdel" disabled={busy} aria-label={`参照資料「${f.name}」を外す`} onClick={f.remove}>
                ×
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <label className="tkpick">
        <input
          type="file"
          multiple
          accept={TASK_FILE_ACCEPT}
          disabled={busy || full}
          onChange={(e) => {
            const files = [...(e.target.files ?? [])];
            e.target.value = ''; // 同じファイルをもう一度選べるように
            if (files.length) onPick(files);
          }}
        />
        ファイルを選ぶ（ここにドロップもできます）
      </label>
      <p className="dnote">
        PDF・画像・Office・txt・md・csv。1つ{TASK_FILE_MAX_BYTES / 1024 / 1024}MB、{TASK_FILES_MAX}個まで。{note}
      </p>
    </fieldset>
  );
}
