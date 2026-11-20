import type { Scenario } from './types';

/** 台本どおりに動くデモ用シナリオ */
export const SCENARIOS: Scenario[] = [
  {
    id: 'app', request: 'コーヒーのレシピ計算ツールを作って', steps: [
      { act: 'in', emoji: '✉️', text: '依頼を受け取る', dur: 1800 },
      { act: 'think', emoji: '💭', text: '何を作るか整理する', dur: 1800 },
      { act: 'file', emoji: '📁', text: '既存のファイルを確認する', dur: 1800 },
      { act: 'type', emoji: '⌨️', text: 'コードを書いて実行する', dur: 2600 },
      { act: 'error', emoji: '⚠️', text: 'エラーが出た', dur: 1400 },
      { act: 'think', emoji: '💭', text: '原因を考える', dur: 1600 },
      { act: 'type', emoji: '⌨️', text: '直して再実行する', dur: 2000 },
      { act: 'check', emoji: '🔍', text: '動作をチェックする', dur: 2400 },
      { act: 'file', emoji: '💾', text: 'ファイルを保存する', dur: 1600 },
      { act: 'out', emoji: '🎉', text: '完成したものを渡す', dur: 2000 },
    ],
  },
  {
    id: 'research', request: '最近のコーヒー豆の価格動向を調べて', steps: [
      { act: 'in', emoji: '✉️', text: '依頼を受け取る', dur: 1800 },
      { act: 'think', emoji: '💭', text: '何を調べるか計画する', dur: 1800 },
      { act: 'read', emoji: '📖', text: '本棚で調べる(Web検索)', dur: 2200 },
      { act: 'think', emoji: '💭', text: '足りないので言葉を変えてみる', dur: 1500 },
      { act: 'read', emoji: '📖', text: 'もう一度調べる', dur: 2000 },
      { act: 'check', emoji: '🔍', text: '情報を突き合わせて確認する', dur: 2400 },
      { act: 'type', emoji: '⌨️', text: '回答をまとめる', dur: 2400 },
      { act: 'out', emoji: '🎉', text: '出典つきで回答を渡す', dur: 2000 },
    ],
  },
  {
    id: 'doc', request: '新商品の提案資料をまとめて', steps: [
      { act: 'in', emoji: '✉️', text: '依頼を受け取る', dur: 1800 },
      { act: 'think', emoji: '💭', text: '資料の構成を考える', dur: 1800 },
      { act: 'read', emoji: '📖', text: '参考資料を調べる', dur: 2200 },
      { act: 'type', emoji: '⌨️', text: 'スライドを作る', dur: 2800 },
      { act: 'check', emoji: '🔍', text: '体裁と誤字を確認する', dur: 2400 },
      { act: 'file', emoji: '💾', text: 'ファイルを保存する', dur: 1600 },
      { act: 'out', emoji: '🎉', text: '資料を渡す', dur: 2000 },
    ],
  },
  {
    id: 'review', request: '今月の請求書をチェックして', steps: [
      { act: 'in', emoji: '✉️', text: '依頼を受け取る', dur: 1800 },
      { act: 'file', emoji: '📁', text: '請求書のファイルを取り出す', dur: 1800 },
      { act: 'type', emoji: '⌨️', text: '一覧表に転記する', dur: 2400 },
      { act: 'check', emoji: '🔍', text: '金額を突き合わせる', dur: 2400 },
      { act: 'think', emoji: '⚠️', text: '1件だけ金額が合わない', dur: 1800 },
      { act: 'type', emoji: '⌨️', text: '確認メモを書く', dur: 2000 },
      { act: 'out', emoji: '🎉', text: '結果を渡す', dur: 2000 },
    ],
  },
];
