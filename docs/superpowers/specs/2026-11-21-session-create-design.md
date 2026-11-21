# セッション作成時に Claude Desktop のセッションを始める

## 目的

部署に Claude（セッション）を増やすとき、種類（Code / チャット / Cowork）を選ぶと、
Claude Desktop で実際にその種類の新しいセッションを始め、できたセッションを DB の `url` に書き戻す。

## わかっている制約（Claude Desktop 6.28899 のリンク処理を読んで確認）

- `claude://code/new?q=<最初のメッセージ>` … Code の新しいセッション（`folder=` も受け付けるが、今回は指定しない）
- `claude://cowork/new?q=<最初のメッセージ>` … Cowork の新しいタスク
- `claude://claude.ai/new?q=<最初のメッセージ>&surface=chat` … 新しいチャット
- どれも **最初のメッセージを入力欄に入れて開くだけ**。セッションができるのはユーザーが送信したとき。
- チャットのリンクにプロジェクトを指定する引数は無い。
- Code はフックで送信を知れる（UserPromptSubmit に `prompt`、`session_id`、`?host_session=local_…`）。
  チャット・Cowork はフックが無く、できたセッションの URL を知る手段が無い。

## ゴール / やらないこと

- ゴール
  - 「セッションを増やす」で名前と種類（Code / チャット / Cowork）を選んで作成できる
  - Code：Desktop で新しい Code セッションを開き、送信されたら自動でそのセッションに紐づけ、
    `url` に `claude://code/continue?session=local_…`（Desktop の ID が無ければ `claude://resume?session=<session_id>`）を書き込む。
    Claude Code との連携（`claude_code_session_id` など）も同時に設定し、状態がリアルタイムに変わる
  - チャット・Cowork：Desktop で新しいチャット／Cowork を開き、アプリに URL の貼り付け欄（クリップボードから貼るボタン付き）を出す。貼ると `url` を書き換える
  - チャット・Cowork の最初のメッセージに「最初の返答で、このチャットの URL を claude-company に貼るよう案内する」指示を入れる
  - 紐づくまでのあいだも、選んだ種類の見た目（Code=サングラス、チャット=ノートPC、Cowork=作業着）で表示する
- やらないこと
  - 作業フォルダの指定（Desktop 側で選ぶ）
  - チャットをプロジェクトの中で始めること（リンクで指定できないため。部署のプロジェクトの扱いは今のまま）
  - チャット・Cowork の URL の自動取得

## 方式

- **Code の紐づけ**：最初のメッセージの末尾に目印 `[claude-company:<token>]`（token は8文字の英数字、作成時にサーバーが発行）を入れる。
  フックの UserPromptSubmit の `prompt` に目印があれば、その token を持つセッションに紐づける。
  （作業フォルダ＋時刻で推測する案は、同じフォルダで複数開くと区別できないので採らない）
- **種類の保存**：`sessions.kind`（`code` / `chat` / `cowork`、NULL 可）を足す。見た目の判定は
  URL → フック連携 → `kind` の順。既存のセッションは NULL のまま（今までどおり URL と連携で決まる）。
- **url の書式**：Code は `claude://code/continue?session=local_…` などの `claude://` を入れる（サーバーだけが書く）。
  利用者が貼る URL のチェック（https://claude.ai/）は変えない。`url` が `claude://` のときは、開くときにそのまま開く。

## データ

`sessions` に追加：

| 列 | 型 | 内容 |
| --- | --- | --- |
| kind | text NULL（CHECK: code/chat/cowork） | 作成時に選んだ種類 |
| link_token | text NULL UNIQUE | Code の紐づけ待ちの目印。紐づいたら NULL |

## API

| メソッド | パス | 変更 |
| --- | --- | --- |
| POST | `/api/sessions` | `{ departmentId, title, kind? }`。kind が code ならレスポンスに `linkToken` を含める。返り値に `openUrl`（Desktop で開くリンク） |
| POST | `/api/hooks` | UserPromptSubmit の `prompt` に目印があれば、そのセッションに紐づけ（`claude_code_session_id`・`claude_desktop_session_id`・`url`・状態）、token を消し、画面に通知 |
| GET | `/api/events` | `session-linked`（紐づいたセッション全体）を追加 |

## 画面

```
セッションを増やす
  Claude の名前  [ Claude 2        ]
  種類  (●) Code   ( ) チャット   ( ) Cowork
                       [← 戻る] [追加して Desktop で開く]

（Code のとき）
  Claude Desktop に新しい Code セッションを開きました。
  入力欄のメッセージを送信すると、自動でこの Claude に紐づきます。   ⏳ 送信を待っています…
                                                           [閉じる]
  → 紐づいたらトースト「○○ が Claude Code のセッションに紐づきました」で閉じる

（チャット / Cowork のとき）
  Claude Desktop に新しいチャットを開きました。
  送信して会話が始まったら、そのチャットの URL を貼ってください。
  URL [ https://claude.ai/chat/…        ] [📋 クリップボードから貼る]
                                      [あとで] [紐づける]
```

- 閉じても、Code は送信されれば裏で紐づく。チャット／Cowork は Claude のメニュー「作業を確認する」から後で貼れる（今の流れ）。
- 最初のメッセージ（入力欄に入る文）
  - Code：`<部署名>の「<名前>」として作業を始めます。\n\n[claude-company:<token>]`
  - チャット／Cowork：`<部署名>の「<名前>」として作業を始めます。\n\n（最初の返答の冒頭で「このチャットの URL をコピーして、claude-company の画面に貼り付けてください」と案内してください）`

## 実装者に任せること

- token の生成方法、目印の正規表現
- ダイアログの細かい文言・CSS
- 種類の選択 UI（ラジオボタン）
