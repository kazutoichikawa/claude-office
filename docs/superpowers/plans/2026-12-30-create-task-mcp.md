# Claude からタスクを作る MCP Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Claude の会話から Claude Office のタスクを作る。

**Architecture:** 標準入出力の MCP サーバー（Node だけ）が `POST /api/tasks` を呼ぶ。サーバーは作成を SSE の `task-changed` で画面に知らせる。

**Tech Stack:** Node.js 22.12+、node:test

**Spec:** docs/superpowers/specs/2026-12-30-create-task-mcp-design.md

## Global Constraints

- ライブラリを足さない。標準出力には JSON-RPC だけを書く
- ツールは `create_task` だけ。文言は日本語

## Review Focus

- アプリが止まっている → 起動を促すエラー
- 応答が返らない → 作られたかもしれないと伝える
- 開始日だけ・長すぎるタスク名 → サーバーの理由をそのまま返す
- 受け付けない項目（`status` など）→ 作らずにエラー
- 接続先が別のアプリ（JSON でない応答）→ 作ったと言わない

### Task 1: 作成を画面に知らせる

**Files:** Modify `server/api/tasks/taskRoutes.ts`（`createTask`）

- [x] 作成できたら `publish({ type: 'task-changed', task: res })`
- [x] `/api/events` を購読して作成し、通知が届くことを確かめる

### Task 2: MCP サーバー

**Files:** Create `claude/connector/index.mjs`・`claude/connector/index.test.mjs` / Modify `package.json`（`test` に追加）

- [x] テスト：実際に起動し、偽の API を相手に initialize・tools/list・作成・Review Focus の5つを確かめる → 失敗を確認
- [x] 実装 → `npm run check` が通る

### Task 3: 配布と説明

**Files:** Create `claude/connector/manifest.json`・`claude/pack.sh` / Modify `package.json`（`mcp:pack`）・`README.md`

- [x] `npm run mcp:pack` で `claude/dist/claude-office.mcpb`（テストは入れない）を作り、展開したものが動くことを確かめる
- [x] README に入れ方・使い方・構成を書く
- [x] 動いているアプリで1件作り、確かめたら消す
