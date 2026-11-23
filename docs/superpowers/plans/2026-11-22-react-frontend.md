# フロントの React 書き直し Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `src/ui/`・`src/main.ts`・`index.html` の手続き的な DOM を React コンポーネントに置き換え、画面のデータを1つのストアにまとめる。見た目・動き・文言は変えない。

**Architecture:** `useReducer` ＋ Context のストア（`src/app/`）。非同期の「操作」は Context で配り、API → dispatch → トースト。ストア → Phaser は `useOfficeScene` の effect、Phaser → ストアは `bus`。名札などの位置は `scene.onFrame` で ref に直接書く。

**Tech Stack:** React 19, react-dom, @vitejs/plugin-react, Vite 8, TypeScript, Phaser 4（既存）

**Spec:** `docs/superpowers/specs/2026-11-22-react-frontend-design.md`

## Global Constraints

- `src/style.css` のクラス名・DOM の入れ子をそのまま使う（見た目を変えない）
- トースト・ボタン・エラーの文言は今のコード（`src/main.ts`・`src/ui/*`）からそのまま写す
- 追加の依存は `react`・`react-dom`・`@types/react`・`@types/react-dom`・`@vitejs/plugin-react` だけ
- `src/game/`・`src/domain/`・`src/services/`・`server/` は変えない（型の export を足す程度は可）
- 最後に `src/ui/`・`src/main.ts` を消す。`el()` や `refresh()` 呼び回しを残さない
- 確認はユーザーの DB `claude_company` を書き換えない（確認用 DB `claude_company_e2e`）

## Review Focus

- ダイアログを閉じたときのフォーカスの戻り先（ID で探す。描き直しでボタンが作り直されても戻る）— 各ダイアログのタスクで手動確認
- 保存中にダイアログを閉じたら、保存が終わっても開き直さない — Modal のタスクで `closedCount` 相当を実装し手動確認
- 名札・吹き出しの追従が毎フレーム React を描き直さない — Task 3 で React DevTools 不要の確認：`OverlayLayer` の描画回数をカウントする一時ログで、スクロール中に増えないこと
- 部署の削除で、その部署のセッション・プロダクト・矢印・依頼文・開いている本棚が消える — Task 1 の reducer テスト
- 日本語入力の変換確定の Enter で部署名の編集が確定しない（`isComposing`）— Task 4 で写す

---

### Task 1: React の導入とストア

**Files:** Modify `package.json`, `tsconfig.json`, `vite.config.ts`; Create `src/app/store.ts`, `src/app/store.test.ts`

**Interfaces — Produces:**
- `type DialogState`（判別共用体。種類は Task 5〜7 が足す。ここでは `{ kind: string }` の土台と `null`）
- `interface AppState { departments; sessions; products; flowEdges: Record<string, FlowEdge[]>; runningSessions: string[]; requests: Record<string, string>; lastFlowRun: FlowRun | null; dialog: DialogState | null; bookshelf: { zoneId: string; anchor: { x: number; y: number } } | null; toast: { text: string; id: number } | null; fallback: boolean }`
- `type Action`（`departments/set`, `department/patch`, `department/remove`, `sessions/upsert`, `sessions/remove`, `products/upsert`, `products/remove`, `ledger/upsert`, `ledger/remove`, `flowEdges/set`, `flowRun/received`, `request/set`, `dialog/open`, `dialog/close`, `bookshelf/open`, `bookshelf/close`, `toast/show`）
- `reducer(state: AppState, action: Action): AppState`、`initialState(data, fallback): AppState`

- [ ] `npm i react react-dom` / `npm i -D @types/react @types/react-dom @vitejs/plugin-react`、`tsconfig` に `"jsx": "react-jsx"`、vite に `react()`
- [ ] テスト：`department/remove` でその部署のセッション・プロダクト・flowEdges・requests が消え、bookshelf がその部署なら null
- [ ] テスト：`departments/set` は col → row の順に並べる
- [ ] テスト：`flowRun/received` は running/waiting で runningSessions に足し、succeeded/failed で外し、lastFlowRun を入れる
- [ ] テスト：`ledger/upsert` / `ledger/remove` が該当プロダクトの costs/sales だけを変える
- [ ] 失敗を確認 → 実装 → `npm test` が通る → コミット

### Task 2: 操作（AppContext）と SSE

**Files:** Create `src/app/AppContext.tsx`, `src/app/actions.ts`

**Interfaces — Produces:**
- `useApp(): { state: AppState; dispatch; actions: Actions; scene: OfficeScene | null }`
- `Actions`：今の `main.ts` の deps 関数すべて（`renameDepartment`, `reorderDepartments`, `createDepartment`, `deleteDepartment`, `linkProject`, `addSession`, `renameSession`, `deleteSession`, `linkSession`, `linkClaudeCode`, `claudeCodeCandidates`, `createProduct`, `updateProduct`, `deleteProduct`, `addRow`, `updateRow`, `removeRow`, `getFlow`, `getSkills`, `getFlowRuns`, `saveFlow`, `runFlow`, `openUrl`, `toast`）。戻り値は今の `Result` 型と同じ
- `makeActions(source, getState, dispatch, sceneRef, fallback): Actions`（React に依存しない純粋な工場。読みやすさのため `main.ts` の対応部分とコメントを写す）

- [ ] 各操作を `main.ts` から写す（成功時の dispatch とトースト文言、404 で画面のデータから外す扱いを含む）
- [ ] SSE（`session-linked` / `session-status` / `flow-run`）を `AppProvider` の effect で受け dispatch。fallback なら繋がない
- [ ] 起動時に各部署のフローの矢印を読む（失敗は無視）
- [ ] typecheck、コミット

### Task 3: フロア（Phaser の埋め込み・同期・重ね表示）

**Files:** Create `src/components/floor/Area.tsx`, `src/components/floor/OverlayLayer.tsx`, `src/app/useOfficeScene.ts`; Move `src/ui/scrollControls.ts` → `src/components/floor/scrollControls.ts`

**Interfaces — Produces:** `Area` は scene を `AppContext` に登録する（`setScene`）。`OverlayLayer` は Director 用に `emote(agent, emoji, variant)` を ref で公開

- [ ] Area：`createGame` を effect で一度だけ。`fitAspect` を写す。アンマウントで `game.destroy`
- [ ] useOfficeScene：spec の「React → Phaser」の表どおり差分を送る（前回の sessions を ref に持って差分を取る）。Director を作り `request` → `request/set` dispatch
- [ ] bus の `agent:click` → `dialog/open { kind: 'agentMenu' }`、`agent:added/removed` → 座席順の再読込（`useSyncExternalStore` か state の version）
- [ ] OverlayLayer：看板・本棚ボタン・名札・吹き出し・スクロールバー・トーストを描き、`scene.onFrame` で位置を ref に書く（`Overlay.pct`/`pctRect` を写す）。吹き出しクリックの分岐は `main.ts` の `onBubbleClick` を写す
- [ ] typecheck、コミット

### Task 4: 部署カード

**Files:** Create `src/components/cards/DepartmentCardList.tsx`, `DepartmentCard.tsx`, `ProductCard.tsx`

- [ ] カード：部署名ボタン・✎ のその場編集（Enter/blur で保存、Esc 取り消し、`isComposing` 無視、不正なら blur で破棄）・× ・依頼文・プロダクト欄・Claude の一覧（座席順、状態の点）・＋セッション（満席表示）・⛓ フロー
- [ ] 並び替え：つまみのドラッグと ← → キー（`DepartmentCardList.attachReorder` 以降を写す）。失敗時は元の並びに戻す
- [ ] 「＋ 部署を追加」
- [ ] typecheck、コミット

### Task 5: モーダルの土台と部署・Claude のダイアログ

**Files:** Create `src/components/dialogs/Modal.tsx`, `OfficeDialog.tsx`

**Interfaces — Produces:**
- `Modal({ open, labelledBy, className, onClose, returnFocus: () => HTMLElement | null, children })`：`showModal`/`close`、背景クリックで閉じる、閉じたら `returnFocus()` にフォーカス
- `DialogState` に今の `OfficeDialogs` の `open*` 1つ＝1種類を足す（`createDepartment`, `departmentDetail`, `projectForm`, `deleteDepartment`, `agentMenu`, `deleteSession`, `claudeCodePicker`, `addSession`, `codeWaiting`, `newChatUrl`, `sessionUrl`、`renameAgent`）。各種類は error/入力値を持てる
- 保存中に閉じたら開き直さない：Modal の開閉ごとに増える番号を見て、待ちのあとで番号が変わっていたら何もしない

- [ ] 各画面を `OfficeDialogs.ts` から写す（文言・フォーカス先・戻る先）
- [ ] `codeWaiting` は `sessions` の該当セッションが紐づいたら（`session-linked`）閉じる
- [ ] typecheck、コミット

### Task 6: プロダクトのダイアログ

**Files:** Create `src/components/dialogs/ProductDialog.tsx`

- [ ] `productDetail`, `productForm`, `deleteProduct`, `ledger`, `ledgerRowForm`, `deleteLedgerRow` を `ProductDialogs.ts` から写す（「📂 資料を見る」含む）
- [ ] 閉じたらプロダクトのボタン、無ければ部署の「＋ プロダクトを追加」へフォーカス
- [ ] typecheck、コミット

### Task 7: フローのダイアログ

**Files:** Create `src/components/dialogs/FlowDialog.tsx`

- [ ] 開いたらフロー・スキル・実行記録を読み、コンポーネントの state に置く
- [ ] `lastFlowRun` がこの部署のものに変わったら実行記録を読み直す
- [ ] 編集・保存・実行・Webhook の表示を `FlowDialogs.ts` から写す
- [ ] typecheck、コミット

### Task 8: 本棚・App・入口・古いコードの削除

**Files:** Create `src/components/Bookshelf.tsx`, `App.tsx`, `Header.tsx`, `Footer.tsx`, `src/main.tsx`; Modify `index.html`, `README.md`; Delete `src/ui/`, `src/main.ts`

- [ ] Bookshelf：`Bookshelf.ts` を写す（ストアの `bookshelf` で開閉、位置とドラッグはコンポーネントの state）
- [ ] main.tsx：`loadData()` → `createRoot(#root).render(<AppProvider><App/></AppProvider>)`。fallback のトースト
- [ ] 開発用 `window.__claudeCompany = { scene, state, actions }`、README を更新
- [ ] `grep -rn "from '../ui\|from './ui\|el(" src` が空、`npm test`・`npm run build` が通る。コミット

### Task 9: 書き直し前後の動作確認

- [ ] 確認用 DB `claude_company_e2e` を作り、`DATABASE_URL` をそれに向けて `db:setup`。API を `API_PORT=8797` で起動
- [ ] 書き直し前（`git worktree add ../cc-before a4a8554` 相当の直前コミット）と後の Vite をそれぞれ別ポートで起動し、同じ Playwright スクリプト（作業用フォルダ、`playwright-core` ＋ Chrome）で spec の操作一覧を流してスクリーンショットとトーストの文言を記録
- [ ] `/api/hooks` にフックを送り、Claude の状態が変わることを確認
- [ ] 差分を直してコミット・プッシュ
