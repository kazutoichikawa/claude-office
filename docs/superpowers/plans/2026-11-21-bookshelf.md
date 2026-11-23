# 部署の本棚 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** プロダクトに Obsidian の資料フォルダ（`doc_path`）を持たせ、部屋の本棚パネルとプロダクトの詳細から `obsidian://` で開けるようにする。

**Architecture:** 検証とリンク生成は `src/domain/rules.ts`（画面とサーバー共用）。DB は `products.doc_path` を追加し、既存のプロダクト API がそのまま運ぶ。本棚は `Overlay` に透明ボタンを重ね、浮かぶパネル `src/ui/Bookshelf.ts` を開く。

**Tech Stack:** TypeScript, Vite, Phaser 4, Hono, Drizzle (Postgres), node:test + tsx

**Spec:** `docs/superpowers/specs/2026-11-21-bookshelf-design.md`

## Global Constraints

- 保管庫名は `'Obsidian Vault'`（定数 `OBSIDIAN_VAULT`）
- `doc_path` は前後の空白と先頭・末尾の `/` を除く。空なら null。`..` の区切りは不可。上限 300 文字（`DOC_PATH_MAX`）
- リンク：`obsidian://open?vault=${encodeURIComponent(VAULT)}&file=${encodeURIComponent(docPath)}`
- 新しい API は作らない

## Review Focus

- 日本語・空白を含むパス（`Claude Company/副業`）→ 正しくエンコードされる（Task 1 のテスト）
- `\` 区切りや先頭 `/` 付きで貼られたパス → 正規化される（Task 1 のテスト）
- 編集で資料フォルダを空にする → null に戻り「資料を見る」が消える（Task 1 のテスト：`''` → null）
- パネルを開いたまま部署を削除・プロダクトを変更 → 閉じる／描き直す（Task 3、手動確認）
- ズーム・スクロール中も透明ボタンが本棚の絵に重なる（Task 3、手動確認）

---

### Task 1: 検証・リンク・DB・API

**Files:** Modify `src/domain/rules.ts`, `src/domain/rules.test.ts`, `src/domain/types.ts`, `server/db/schema.ts`, `server/repository.ts`, `README.md`; Create `drizzle/0019_*.sql`（generate）

**Interfaces — Produces:**
- `OBSIDIAN_VAULT: string`, `DOC_PATH_MAX = 300`
- `validateDocPath(raw: unknown): Check<string | null>`
- `obsidianFolderUrl(docPath: string): string`
- `ProductInput.docPath: string | null`（`Product` にも乗る）

- [ ] テスト `validateDocPath`：`'  /Claude Company/副業/ '` → `'Claude Company/副業'`、`'a\\b'` → `'a/b'`、`''`・`null`・`undefined` → null、`'a/../b'` → 失敗、301 文字 → 失敗、数値 → 失敗
- [ ] テスト `obsidianFolderUrl('Claude Company/副業')` → `'obsidian://open?vault=Obsidian%20Vault&file=Claude%20Company%2F%E5%89%AF%E6%A5%AD'`
- [ ] テスト `validateProductInput({ name: 'x', docPath: 'a/b' }, false)` の value.docPath が `'a/b'`、`({ docPath: '' }, true)` → `{ docPath: null }`、`({ name: 'x' }, true)` に docPath が無い
- [ ] `npm test` が失敗することを確認 → 実装 → 通ることを確認
- [ ] schema に `docPath: text('doc_path')`、`npm run db:generate`、`toProduct` に `docPath`
- [ ] `npm run typecheck` が通る。コミット

### Task 2: プロダクトの詳細とフォーム

**Files:** Modify `src/ui/ProductDialogs.ts`, `src/style.css`

- [ ] フォームに「資料フォルダ（Obsidian の保管庫の中のパス）」入力欄（placeholder `Claude Company/副業`、maxLength `DOC_PATH_MAX`）。送信値に `docPath`
- [ ] 詳細：URL の下に「資料」行（パス + 「📂 資料を見る」ボタン → `window.location.href = obsidianFolderUrl(p.docPath)`）。未設定なら出さない
- [ ] typecheck、コミット

### Task 3: 本棚ボタンと本棚パネル

**Files:** Create `src/ui/Bookshelf.ts`; Modify `src/ui/Overlay.ts`, `src/game/world/officeLayout.ts`（本棚の矩形を定数に）, `src/main.ts`, `src/style.css`

**Interfaces — Produces:**
- `BOOKSHELF_RECT = [10, 14, 36, 18]`（部屋の原点からの x, y, w, h）
- `Overlay.onBookshelf(handler: (zoneId: string, el: HTMLElement) => void)`
- `class Bookshelf { open(zoneId, anchor); refresh(depts, products); close() }`

- [ ] `DepartmentRoom` の本棚描画を `BOOKSHELF_RECT` 由来に（見た目は不変）
- [ ] Overlay：部署ごとに `button.shelf` を本棚の矩形に重ね、看板と同じ `pct()` で追従。部署の増減（`relayout`）で作り直す
- [ ] Bookshelf パネル：本棚のそばに出す・見出しドラッグで移動・× / Esc で閉じてボタンにフォーカスを戻す・パス未設定は disabled で「パス未設定」・0 件は「プロダクトはありません」
- [ ] main.ts：プロダクト・部署の変更時に `refresh`（部署が消えたら close）
- [ ] typecheck・build・`npm test`、ブラウザで本棚を押してパネルと Obsidian リンクを確認。コミット
