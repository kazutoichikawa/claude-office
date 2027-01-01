# Jira トークンの Keychain 保存 Implementation Plan

**Goal:** 設定ページから Jira の API トークンを登録し、Keychain に保存する。

**Spec:** docs/superpowers/specs/2027-01-02-keychain-token-design.md

- [x] 1. `server/lib/keychain.ts`：`readToken(): Promise<string | null>`・`saveToken(token)`・`removeToken()`・`KeychainError`。テストは `server/jiraToken.test.ts`（偽の `security`）
- [x] 2. `server/lib/jiraClient.ts`：`tokenState(): Promise<{ token, source }>`（Keychain → `.env` → 環境変数）。`src/domain/ticket.ts` に `validateToken`
- [x] 3. `PUT /api/ticket-token`（`{ tokenSource, tokenError }` を返す）・`DELETE /api/ticket-token`（204）。`GET /api/ticket-connections` は `tokenSource`・`tokenError` を返す（`tokenSet` は無くす）
- [x] 4. 画面：`src/components/settings/JiraToken.tsx` と、`dataSource`・`actions`
- [x] 5. README・`.env.example`・`server/db/schema.ts` の説明を直し、`npm run check` と画面で確かめる

**Review Focus:** 空白や改行の付いた貼り付け／ロック中／保存の失敗が 0 で終わる／`.env` に残ったまま削除／トークンが引数・返事・エラーに出ない
