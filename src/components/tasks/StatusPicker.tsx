import type { CSSProperties } from 'react';
import { TASK_STATUS_LOOK, TASK_STATUSES } from '@/domain/taskPlan';
import type { TaskStatus } from '@/domain/types';

/** ステータスの色の丸。押すとその場で選び直せる（中身は透明な select） */
export function StatusPicker({ status, title, onChange }: { status: TaskStatus; title: string; onChange: (s: TaskStatus) => void }) {
  const look = TASK_STATUS_LOOK[status];
  return (
    <span className="tkst" data-status={status} style={{ '--sc': look.color } as CSSProperties} title={`${look.label}（押すと変更）`}>
      <select
        aria-label={`「${title}」のステータス`}
        value={status}
        onPointerDown={(e) => e.stopPropagation()}
        onChange={(e) => onChange(e.target.value as TaskStatus)}
      >
        {TASK_STATUSES.map((s) => (
          <option key={s} value={s}>
            {TASK_STATUS_LOOK[s].label}
          </option>
        ))}
      </select>
    </span>
  );
}
