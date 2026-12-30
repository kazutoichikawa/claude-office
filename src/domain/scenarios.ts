import type { Scenario } from '@/domain/types';

/** 台本どおりに動くデモ用シナリオ */
export const SCENARIOS: Scenario[] = [
  {
    id: 'app', request: 'コーヒーのレシピ計算ツールを作って', steps: [
      { act: 'in', dur: 1800 },
      { act: 'think', dur: 1800 },
      { act: 'file', dur: 1800 },
      { act: 'type', dur: 2600 },
      { act: 'error', dur: 1400 },
      { act: 'think', dur: 1600 },
      { act: 'type', dur: 2000 },
      { act: 'check', dur: 2400 },
      { act: 'file', dur: 1600 },
      { act: 'out', dur: 2000 },
    ],
  },
  {
    id: 'research', request: '最近のコーヒー豆の価格動向を調べて', steps: [
      { act: 'in', dur: 1800 },
      { act: 'think', dur: 1800 },
      { act: 'read', dur: 2200 },
      { act: 'think', dur: 1500 },
      { act: 'read', dur: 2000 },
      { act: 'check', dur: 2400 },
      { act: 'type', dur: 2400 },
      { act: 'out', dur: 2000 },
    ],
  },
  {
    id: 'doc', request: '新商品の提案資料をまとめて', steps: [
      { act: 'in', dur: 1800 },
      { act: 'think', dur: 1800 },
      { act: 'read', dur: 2200 },
      { act: 'type', dur: 2800 },
      { act: 'check', dur: 2400 },
      { act: 'file', dur: 1600 },
      { act: 'out', dur: 2000 },
    ],
  },
  {
    id: 'review', request: '今月の請求書をチェックして', steps: [
      { act: 'in', dur: 1800 },
      { act: 'file', dur: 1800 },
      { act: 'type', dur: 2400 },
      { act: 'check', dur: 2400 },
      { act: 'think', dur: 1800 },
      { act: 'type', dur: 2000 },
      { act: 'out', dur: 2000 },
    ],
  },
];
