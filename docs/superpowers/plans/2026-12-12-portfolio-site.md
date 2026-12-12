# 自己紹介サイト（ポートフォリオ） Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 副業の発注者が短時間で判断し問い合わせに進める、1ページの静的ポートフォリオサイトを作る。

**Architecture:** 文言・実績・リンクを `src/content.ts` に集め、`src/render.ts` の純粋関数が HTML 文字列を組み立て、`src/main.ts` が `#app` に差し込む。ビルド結果は静的ファイルだけで、Cloudflare Pages に置ける。

**Tech Stack:** Vite + TypeScript（素の DOM）、テストは Node の組み込みテストランナー + tsx（`claude-company` と同じ）、見た目の確認は Playwright。

**Spec:** `docs/superpowers/specs/2026-12-12-portfolio-site-design.md`

## Global Constraints

- サイトは `claude-company` とは別のリポジトリ。作業場所は `/home/user/portfolio`（ローカルの git）。GitHub に非公開リポジトリ `portfolio` を作るのは、最後にユーザーの了承を得てから
- 区切りの順番：ひとこと紹介（`#hero`）→ できること（`#services`）→ 実績（`#works`）→ 依頼の流れ（`#flow`）→ 問い合わせ（`#contact`）
- トップの一文：「Webアプリの新規開発から、既存システムの改修・不具合対応まで。」
- 実績の並び：振込サービス → スポットコンサルのマッチングプラットフォーム → アンケート回答集計サービス → C向けメディアサイト → claude-company → データ分析スクリプト
- ユーザーが言っていない事実は書かない。未記入は `【要入力：…】` の目印で残す
- 「相談する」ボタンはヘッダー・ひとこと紹介・各区切りの末尾に置き、すべて `#contact` へ飛ぶ
- 幅 360px でも横スクロールが出ない
- 依存は vite・typescript・tsx だけ（UI ライブラリは入れない）

## Review Focus

- 文言に `<` `&` `"` が入る → そのまま文字として表示され、HTML として解釈されない（Task 2 のテスト `escapes html in content`）
- 実績の `url` が空 → リンクを出さず、壊れたリンクにならない（Task 2 のテスト `omits link when url is empty`）
- 問い合わせ先の URL が未記入（目印のまま）→ 外部リンクにせず、目印の文字として表示する（Task 2 のテスト `contact placeholder is not a link`）
- 長い単語・URL がスマホ幅に入る → 横スクロールが出ない（Task 3 の Playwright 確認）
- JavaScript が遅い・失敗する → 中身が空白のページにならないよう、`index.html` に `<noscript>` で問い合わせ先の案内を置く（Task 1）

---

### Task 1: 土台（Vite + TypeScript + テスト環境 + OGP）

**Files:**
- Create: `package.json`, `tsconfig.json`, `index.html`, `.gitignore`, `src/main.ts`（仮）

- [ ] **Step 1:** `git init`、`package.json` に scripts `dev`=`vite`、`build`=`tsc --noEmit && vite build`、`test`=`node --import tsx --test src/**/*.test.ts`、`preview`=`vite preview`。devDependencies は vite・typescript・tsx
- [ ] **Step 2:** `index.html`：`lang="ja"`、`<title>`・description・OGP（`og:title` `og:description` `og:type=website`）、`<div id="app"></div>`、`<noscript>` の案内
- [ ] **Step 3:** `npm install && npm run build` → `dist/index.html` ができる
- [ ] **Step 4:** Commit「土台を作る」

### Task 2: 中身のデータと描画

**Files:**
- Create: `src/content.ts`, `src/render.ts`, `src/render.test.ts`

**Interfaces:**
- Produces:
  - `type Work = { name: string; summary: string; role: string; tech: string[]; url: string }`
  - `type Content = { name: string; lead: string; intro: string; services: { title: string; body: string }[]; works: Work[]; flow: { title: string; body: string }[]; contact: { label: string; url: string }[] }`
  - `export const content: Content`（`src/content.ts`）
  - `export function escapeHtml(s: string): string`
  - `export function isPlaceholder(s: string): boolean`（`【要入力` で始まる）
  - `export function renderPage(c: Content): string`（`src/render.ts`）

- [ ] **Step 1: 失敗するテストを書く**（`renderPage` にテスト用の `Content` を渡す）
  - `sections in order`：`id="hero"` `services` `works` `flow` `contact` の出現位置が昇順
  - `lead is shown`：`c.lead` が含まれる
  - `works keep order`：実績名の出現位置が配列順
  - `escapes html in content`：`summary: '<b>&"'` → `&lt;b&gt;&amp;&quot;` を含み `<b>` を含まない
  - `omits link when url is empty`：`url: ''` の実績カードに `<a` が無い
  - `contact placeholder is not a link`：`url: '【要入力：URL】'` → `href="【要入力` を含まない
  - `cta buttons point to contact`：`href="#contact"` が 3 個以上
- [ ] **Step 2:** `npm test` → 失敗
- [ ] **Step 3:** `render.ts` を実装。`content.ts` は設計書の文言・6件の実績（`role` と `url` は目印、`tech` は claude-company だけ `["Vite","TypeScript","Phaser","Koa","PostgreSQL"]`、ほかは `["【要入力：使った技術】"]`）、できること4項目、依頼の流れ「相談→見積もり→開発→納品」、問い合わせ先（フォーム・クラウドワークス・ランサーズ・ココナラ、すべて目印）
- [ ] **Step 4:** `npm test` → 全部 PASS、`npm run build` → 成功
- [ ] **Step 5:** Commit「中身と描画を作る」

### Task 3: 見た目（CSS）と表示確認

**Files:**
- Create: `src/style.css`
- Modify: `src/main.ts`（`renderPage(content)` を `#app` に入れ、CSS を読む）

- [ ] **Step 1:** 落ち着いた配色（白地・紺系のアクセント）、固定ヘッダー、実績はカードのグリッド（スマホで1列）、`overflow-wrap: anywhere`、目印は薄い黄色の背景で目立たせる
- [ ] **Step 2:** `npm run build && npm run preview` を起動し、Playwright で幅 390 と 1280 のスクリーンショットを撮り、`document.documentElement.scrollWidth <= innerWidth` を両方で確認、コンソールエラー 0
- [ ] **Step 3:** Commit「見た目を整える」

### Task 4: 使い方の README と公開の準備

**Files:**
- Create: `README.md`

- [ ] **Step 1:** 書き換え方（`src/content.ts` だけ触る、`【要入力：…】` を検索して埋める）、ローカル確認、Cloudflare Pages の設定（ビルドコマンド `npm run build`、出力 `dist`）
- [ ] **Step 2:** `npm test && npm run build` → 成功
- [ ] **Step 3:** Commit「README を書く」
- [ ] **Step 4:** ユーザーに GitHub の非公開リポジトリ `portfolio` を作って push してよいか確認する
