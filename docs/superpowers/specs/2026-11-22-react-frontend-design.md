# フロントの画面部品を React で書き直す

## 目的

画面（DOM）の部品が読みにくい。`el()` で要素を組み立て、データが変わるたびに `main.ts` から
`cards.setProducts()`・`bookshelf.refresh()`・`refreshZone()` などを手で呼んで描き直している。
どのデータの変更でどこを描き直すかを追わないと読めない。

React（Vite + React）に書き直し、**データを1か所に置き、画面はデータから宣言的に描く**形にして読みやすくする。

## ゴール / やらないこと / 失敗とみなすこと

- ゴール
  - `src/ui/`・`src/main.ts`・`index.html` の画面部品を React のコンポーネントに置き換える
  - 画面のデータ（部署・セッション・プロダクト・フローの矢印・実行中の工程・依頼文）を1つのストアに置き、変更はストアの操作だけで画面に反映される
  - 見た目・操作・文言は今と同じ
- やらないこと
  - Phaser（`src/game/`）の書き直し。React のコンポーネントの中に埋め込んでそのまま使う
  - `src/domain/`・`src/services/dataSource.ts`・`src/services/Director.ts`・`server/` の変更（型の都合の小さな変更は可）
  - CSS の作り直し（`src/style.css` とクラス名をそのまま使う）
  - 部品集（MUI など）、状態管理ライブラリ（Redux・Zustand など）、ルーター、テスト用ライブラリの追加
  - 新機能・見た目の改善
- 失敗とみなすこと
  - 動きが変わる（トーストの文言、ダイアログの戻る先、閉じたときのフォーカスの戻り先、Esc の挙動など）
  - Claude の名札・吹き出しの追従がカクつく（毎フレーム React を描き直す作りにしない）
  - 古い手続き的なコード（`el()`、`refresh()` の呼び回し）と React が混ざって残る

## 方式（検討した案）

| 案 | 内容 | 判断 |
| --- | --- | --- |
| **A. まとめて書き直す（採用）** | 画面部品をすべて React に。Phaser・ロジック・CSS は残す | ストアに一本化でき、読みやすさの目的に直結。ユーザーが選択 |
| B. 画面ごとに少しずつ移す | 部署カードから順に React に | 移行中は React 側と `main.ts` の変数をつなぐコードが要り、それ自体が読みにくく最後は捨てる |
| C. A ＋ CSS Modules | CSS も部品ごとに分ける | 作業が大きく見た目が崩れやすい。必要なら後で別に |

## 構成

```
index.html                 … <div id="root"> と main.tsx を読むだけ（ヘッダー・フッターも React へ）
src/main.tsx               … データを読み込み、<App> を描く
src/app/
  store.ts                 … 状態の型・reducer・アクション（純粋関数。テストを書く）
  AppContext.tsx           … ストアと「操作」（API を呼んでから dispatch する非同期関数）を配る
  useOfficeScene.ts        … ストア → Phaser の同期（下記）
src/components/            … 画面の部品（.tsx）
  App.tsx, Header.tsx, Footer.tsx
  floor/Area.tsx           … Phaser のキャンバス＋重ね表示の枠。ホイール・ピンチ（今の scrollControls を流用）
  floor/OverlayLayer.tsx   … 看板・本棚ボタン・名札・吹き出し・スクロールバー・トースト
  cards/DepartmentCardList.tsx, DepartmentCard.tsx, ProductCard.tsx
  dialogs/Modal.tsx        … <dialog> の共通部品（開閉・外側クリック・Esc・閉じたらフォーカスを戻す）
  dialogs/OfficeDialog.tsx … 部署・Claude 系の画面（今の OfficeDialogs の各 open*）
  dialogs/ProductDialog.tsx, FlowDialog.tsx
  Bookshelf.tsx
src/game/ ・ src/domain/ ・ src/services/ … そのまま
```

削除：`src/ui/`（`dom.ts`・`Overlay.ts`・各 Dialogs・components）、`src/main.ts`。
`src/core/EventBus.ts` は Phaser からの通知（Claude のクリック・着席・退席）にだけ残す。

## データ（ストア）

`useReducer` ＋ Context。状態：

| キー | 内容 |
| --- | --- |
| departments | `Department[]`（サーバーと同じ並び：col → row） |
| sessions | `Session[]` |
| products | `Product[]` |
| flowEdges | `Record<部署ID, FlowEdge[]>` |
| runningSessions | 承認待ち・実行中の工程のセッション ID |
| requests | `Record<部署ID, 依頼文>`（Director から） |
| dialog | 開いているモーダルの画面（下記）。無ければ null |
| bookshelf | 開いている本棚の部署 ID と位置。無ければ null |
| toast | 表示中のトーストの文言と ID |
| lastFlowRun | SSE で最後に届いた工程の実行（開いているフローのダイアログが記録を読み直すきっかけ） |
| fallback | DB 未接続（モック）か |

- 派生する値（部署の Claude の一覧・人数、稼働人数、`computeWorld(departments)`）はストアに持たず、描画時に計算する。
- 「操作」（`createProduct`・`linkSession` など。今 `main.ts` の deps にある関数すべて）は `AppContext` に置き、`source` を呼んで成功したら dispatch・トーストする。文言・エラー時の扱い（404 で画面のデータから外す等）は今の `main.ts` と同じ。
- Server-Sent Events（`session-linked`・`session-status`・`flow-run`）は `App` の effect で受けて dispatch する。
- ダイアログが開いたときに自分で読み込むデータ（フロー・スキルの候補・実行記録、Claude Code の連携候補）はストアに入れず、そのダイアログのコンポーネントの state に置く（*実装者判断*）。
  - SSE で届いた変化は、ストアの `lastFlowRun`（最後に届いた工程の実行）と `sessions` に入れ、開いているダイアログは effect でそれを見て実行記録を読み直す・紐づけ待ちの画面を閉じる（今の `runChanged`・`sessionLinked` と同じ動き）。

## Phaser との境目

React → Phaser（`useOfficeScene` の effect。ストアの変化を見て命令を送る）

- departments が変わる → `scene.setWorld(computeWorld(...))`
- sessions が増える・減る → `scene.addAgent` / `scene.removeAgent`
- session の名前・種類・状態が変わる → `agent.name`、`scene.setAgentKind`、`director.setState`
- flowEdges・runningSessions が変わる → `scene.setFlowLinks`
- 部署の追加 → `scene.scrollToZone`

Phaser → React

- `bus` の `agent:click` → Claude のメニューを開く
- `agent:added` / `agent:removed` → 座席の順を読み直す（部署カードの Claude の並び）
- Director の `request` → `requests` を dispatch。`emote` → 下の名札の層へ直接

操作から Phaser への一度きりの命令（*実装者判断*）

- Claude の着席・退席は上の同期だけで行う。操作は scene を直接触らない。
  - 新しい Claude の ID は `claude:<セッションID>` と決まっているので、`addSession` は着席を待たずに次の画面（Code の紐づけ待ちなど）へ進める。
  - 満席はサーバーが 409 で断るので、席の無いセッションがストアに入ることはない。同期で `addAgent` が null を返したら（念のため）トーストで知らせるだけにする。
- カメラの移動（部署を追加したら `scrollToZone`）は、操作から scene の参照を通して直接呼んでよい。

名札・吹き出し・看板・本棚ボタンの**位置**

- 要素は React で描き、位置は `scene.onFrame` で毎フレーム ref の `style` を直接書き換える（今の `Overlay.sync` と同じ計算）。React の再描画は位置では起こさない。
- 吹き出しの絵文字（Director の `emote`）も毎秒変わるので、ref に直接書く（今と同じ）。

## モーダル（ダイアログ）

今の3つのダイアログクラスは「1つの `<dialog>` の中身を入れ替える画面遷移」になっている。React では

- `dialog` 状態を判別共用体にする：例 `{ kind: 'agentMenu', agentId, error? }`、`{ kind: 'productDetail', productId }`、`{ kind: 'ledger', ledger: 'costs', productId }`、`{ kind: 'flow', zoneId }` …（今の `open*` メソッド1つ＝1種類）
- 「戻る」「保存後に詳細へ」は `dialog` を書き換えるだけ
- 閉じたときのフォーカスの戻り先は、今と同じく要素ではなく ID（部署 ID・プロダクト ID・Claude ID）で覚え、閉じた時点で探す
- 保存を待つあいだに閉じられたら、終わっても開き直さない（今の `closedCount` と同じ考え方）
- 3種類のダイアログ（部署・Claude／プロダクト／フロー）は今どおり別々の `<dialog>`（同時に開くのは1つ）

## 依存

- 追加：`react`・`react-dom`・`@types/react`・`@types/react-dom`・`@vitejs/plugin-react`（React 19 系）
- `tsconfig.json`：`"jsx": "react-jsx"`

## 完成の確認

- `npm test`・`npm run build` が通る。`store.ts` の reducer にテストを足す（部署の削除でセッション・プロダクト・矢印も消える、等）
- ブラウザ（Playwright）で、書き直し前の `main` と同じ操作をして同じ結果になること：
  部署の追加・名前変更・並び替え・削除／セッションの追加・名前変更・紐づけ・削除／プロダクトの作成・編集・削除・費用売上の行／フローの編集・保存／本棚／吹き出しを押す／ズーム・スクロール
- 書き直し前後のスクリーンショットを見比べ、見た目が変わっていないこと
- 確認の進め方（*実装者判断*）
  - ブラウザ操作のスクリプトはリポジトリに入れず、作業用フォルダで `playwright-core` と Mac の Chrome を使う（依存を増やさない）。
  - **ユーザーの実データ（DB `claude_company`）は書き換えない**。確認用の DB `claude_company_e2e` を作ってマイグレーション・初期データを入れ、API を別ポートで起動して、書き直し前（`main` の作業コピー）と後の両方をそれに向けて同じ操作をする。
  - SSE は確認用の API の `/api/hooks` にフックの JSON を送って `session-status` を起こし、Claude の状態が変わることを見る。
- 開発用の `window.__claudeCompany` は `{ scene, state, actions }` を出すように変え、README を合わせる（*実装者判断*）

## 実装者に任せること

- コンポーネントの細かい分け方・ファイル名（上の構成から外れてもよい）
- reducer のアクション名
- フックの切り出し方
