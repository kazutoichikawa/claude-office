import type { Department, Session } from '@/domain/types';
import { randomClaudeColor } from '@/domain/rules';

/*
 * 初期データ。フロントのモック表示と、DB の seed（server/seed.ts）の両方で使う。
 */

/** 部署の設定。ここに1行足すと部屋が増える。Claude プロジェクトは画面から紐づける */
export const DEPARTMENTS: Department[] = [
  { id: 'dev', name: '開発部', color: '#4aa3df', col: 0, row: 0, scenarioId: 'app', claudeProjectUrl: null },
  { id: 'research', name: 'リサーチ部', color: '#4fbf8f', col: 1, row: 0, scenarioId: 'research', claudeProjectUrl: null },
  { id: 'planning', name: '企画部', color: '#f2b84b', col: 0, row: 1, scenarioId: 'doc', claudeProjectUrl: null },
  { id: 'admin', name: '管理部', color: '#e0705a', col: 1, row: 1, scenarioId: 'review', claudeProjectUrl: null },
];

/** セッション。部署ごとに最大10まで席に着く（SEATS_PER_DEPARTMENT） */
export const SESSIONS: Session[] = DEPARTMENTS.map((d) => ({
  id: `${d.id}-1`, title: 'Claude', color: randomClaudeColor(), departmentId: d.id, status: 'idle',
}));

