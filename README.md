# claude-office

Claude の作業をドット絵の「会社」でビジュアライズするアプリ（Vite + TypeScript + Phaser 4）。

## セットアップ

新しい PC では手順1〜2を済ませれば画面が動き、3〜5 は使う機能に合わせて足す。

### 1. 必要なもの

| もの | 使いみち |
| --- | --- |
| Git・Node.js 22.12 以上 | API と画面（26 で動作確認） |
| Claude Desktop（Mac） | セッションの同期と、セッションを開くとき |
| Xcode のコマンドラインツール | Mac アプリを作るときだけ（`xcode-select --install`） |

Mac を前提にしている。Claude Desktop との同期と Mac アプリは、ほかの OS では使えない。

### 2. インストールして起動する

```bash
git clone https://github.com/kazutoichikawa/claude-office.git
cd claude-office
npm install
npm run db:setup          # データのファイル（SQLite）を作る → マイグレーション適用 → 初期データ投入
npm run dev               # API (8787) + 画面 (http://localhost:5173)
```

http://localhost:5173 を開き、部署の部屋が並べば完了。「DBに接続できないため、モックデータで…」と出たら、`npm run db:setup` を済ませたかと、API のログを確かめる。

データは `~/Library/Application Support/Claude Office/claude-office.db` の1つのファイルに入る（SQLite。別に動かしておくものは無い）。場所は `.env` の `DB_FILE` で変えられる。

`npm run db:setup` は最初の1回だけ。使い始めてから流すと、初期の部署の名前や並びが元に戻る。更新を取り込んだあとは、代わりに `npm run db:migrate` を使う。

### 3. Claude Code の状態を映す（フック）

`hooks/claude-code-hooks.example.json` の `hooks` の中身を `~/.claude/settings.json` の `hooks` に書き足す（すでにあるフックは残す）。以後、Claude Code で作業すると、その Claude の状態がオフィスに出る。くわしくは「Claude の状態（フック連携）」。

### 4. Mac アプリを入れる（任意）

```bash
npm run app:install       # ~/Applications/Claude Office.app を作る
open ~/Applications/Claude\ Office.app
```

Claude くんが画面の下を歩き、クリックするとオフィスが開く。サーバーはアプリが起動するので `npm run dev` は要らない。くわしくは「Mac アプリ」。

### 5. Jira（任意）

- Jira のチケットを出すには、設定ページ（「オフィス」「タスク」のタブの右の「⚙ 設定」）で API トークンを登録し、スペースをつなぐ。くわしくは「Jira のチケット」。

### 6. 前の PC のデータを引き継ぐ（任意）

前の名前（claude-company）のままにしているもの：`~/Library` の保存先とログのフォルダ、画面の設定の保存キー、Mac アプリと拡張機能の ID。変えると、今あるデータや許可とのつながりが切れる。

部署・セッション・タスクなどは `~/Library/Application Support/Claude Office/` にあり、Git には入らない（`claude-office.db` がデータ、`task-files/` がタスクの参照資料）。引き継ぐときは、手順2の `npm run db:setup` の代わりに次を行う。

1. 前の PC で Claude Office（と `npm run dev`）を終了し、`Claude Office` フォルダを新しい PC の同じ場所へ写す。動いたまま写すと、直前の変更が `claude-office.db-wal` に残っていて抜けることがある。
2. 新しい PC で `npm run db:migrate` を流す。

動かしたままバックアップを取るときは、ファイルをコピーせず、次のコマンドを使う。

```bash
sqlite3 ~/Library/Application\ Support/Claude\ Office/claude-office.db ".backup '$HOME/Desktop/claude-office-backup.db'"
```

- `.env` も Git に入らないので、新しい PC で作り直す。Jira の API トークンは Keychain にあり、フォルダを写しても付いてこないので、新しい PC の設定ページで登録し直す。トークンやパスワードはチャットやメールで送らない。
- この Mac の Claude Code のセッションは、その Mac の中にしか無い。引き継いでも、新しい PC からは続きを開けない。

## 開発

- DB に繋がらないときは、画面はモックデータで表示し、その旨をトースト表示します。
- `npm run build` で型チェック（フロント + サーバー）と本番ビルド。
- `npm test` で `src/**/*.test.ts`・`server/*.test.ts`（一時フォルダの DB を使う）と `claude/connector/index.test.mjs` のテスト（Node の組み込みテストランナー + tsx）。
- `npm run typecheck` で型チェック（`tsconfig.json`＝画面、`server/tsconfig.json`＝サーバー・`src/domain`・`drizzle.config.ts`・`vite.config.ts`）。
- `npm run lint` で Linter（[Biome](https://biomejs.dev/)、設定は `biome.json`。推奨ルール＋React のルール、整形はしない）。エラーがあると失敗し、警告（`!` の非 null 表明など）は表示だけ。
  - 相対パスのインポート（`./`・`../`）は禁止。`@/`（＝`src/`）と `@server/`（＝`server/`）から書く。別名は `tsconfig.json` と `server/tsconfig.json` の `paths` で決める。
  - TypeScript 7（Go 版）はプログラムから呼べる API が無く ESLint の typescript-eslint が使えないため、TypeScript に頼らない Biome を使う。
  - 意図的にルールから外す行は `// biome-ignore <ルール>: <理由>` を書く（JSX の中は `{/* biome-ignore … */}`）。
- `npm run check` で Linter → 型チェック → テストをまとめて実行。

### アクセスできる範囲

この Mac の中からだけ使える。画面・Mac アプリ・Claude の拡張機能（MCP）は `localhost`、Claude Code のフックは Unix ソケットで届き、同じ Wi-Fi のほかの端末からは届かない。

- API は `127.0.0.1` と `::1` だけで待ち受ける（`server/index.ts`）。さらに、接続元か Host がこの Mac でないとき、Origin が Host と違うときは 403 で断る（`src/domain/localAccess.ts`）。ブラウザで開いたよそのサイトや、この Mac の別のポートのページからの呼び出しも、これで断る。
- API には鍵が要る（`requireKey`）。鍵はサーバーが `~/Library/Application Support/claude-company/api-key`（自分だけが読める）に作り、画面のサーバー（Vite）が中継するときに付ける。鍵なしで使えるのは、`GET /api/health` と、MCP が使う `GET /api/tasks`・`POST /api/tasks`・`PUT /api/tasks/:id/status`・`GET /api/departments`・`GET /api/sessions`・`POST /api/sessions`・`DELETE /api/sessions/:id` だけ（`isOpenRoute`）。この Mac のほかのプログラムからも、これらは鍵なしで使える。
- フックは、同じフォルダの Unix ソケット（`hooks.sock`、自分だけが開ける）だけで受ける。会話やツールの中身が入るので、ポートを先に使ったほかのプログラムに渡らないようにしている。
- 画面のサーバー（5173・5273）は、この Mac の中のどのアプリからでも使える。そこを通せば、フック以外の API は使えてしまう。
- 画面と API は、よそのサイトの枠の中に出せない（`frame-ancestors 'none'`）。
- データのファイル（SQLite）は、自分だけが読める権限で、画面のサーバーが配らないプロジェクトの外に置く。DB のポートは開かない。

## 連携セッションの一覧（フロアの下の「オフィス」タブ）

セッションを並べる（タスクのためだけのものは除く）。部署ごとに（中は並び替えた順。並び替えていないものは席の順で後ろに続く）、最後に未配属を並べる（いなければ出さない）。1行に1つで、上から下へ、列の終わりで次の列の上へ流す。だから、キーで選ぶと行き先はいつも「1つ下」（列の終わりでは次の列の上）になる。列の数は幅で決まる。連携済みのものには状態（待機中・処理中など）、まだセッションの無いものには「未紐づけ」を出し、種類は左のアイコンで表す（吹き出し＝チャット、`</>`＝Code、時計＝スケジュール、2人＝Cowork。色はフロアの Claude と同じ。種類が決まっていなければ四角。`src/components/KindIcon.tsx`。タスクの種別も同じアイコンで、担当の Claude がいればその色、いなければ灰色）。

- control を押したまま `]` で下へ、`[` で上へ選ぶ（端で反対側に回る）。選んだ Claude はフロアで黄色い枠が付き、見える位置まで動く。
- control を離すと、選んでいるセッションを Claude Desktop で開く。Claude Desktop が別のデスクトップ（操作スペース）にあれば、そこへ移る。Mac アプリではオフィスが手前に残り、Claude Desktop はそのすぐ後ろ（ほかのアプリより手前）に来るので、続けて選べる（次は、いま開いたセッションの続きから）。Claude Desktop へは ⌘Tab かクリックで移る。ブラウザで使うときは Claude Desktop が手前に出る。Esc を押すか、別のアプリに移ると、開かずにやめる。
- 行をクリックしても開く。未紐づけの行をクリックすると、紐づける画面が開く。右クリックすると、その場所に Claude のメニューが浮かぶ。ダイアログや本棚を開いているあいだは、キーは効かない。
- Mac アプリでは、ほかのアプリを使っているときも、オフィスを閉じて Claude くんが歩いているときも、control + `]` / `[` と、タブを切り替える control + 1 / 2、タスクを追加する control + `;` が効く（押すとオフィスが手前に出る。閉じていれば開く。`mac/hotkey.swift` の `ShortcutKeys`）。アプリが動いているあいだ、このキーはほかのアプリには届かない（ターミナルの control + `[` ＝ Esc など）。困るときは設定ページで別のキーに変えるか、アプリを終了する。ブラウザでは、オフィスの画面を使っているときだけ効く。

## タスク（フロアの下の「タスク」タブ）

Jira の Planyway のようなタイムライン。1行に1タスクで、左にタスク名・ボタン・×（削除）、右に期間の長さのバーを置く。バーと左の丸の色はステータス。部署は出さない。参照URLのあるタスクには、種別の右に鎖のアイコンが出て、押すとブラウザで開く（Jira のチケットは番号がリンク）。Jira のチケットを上、このアプリのタスクを下にまとめ、それぞれ始まりの早い順に並べる。

- それぞれのまとまりの中は、締め切り（終了日）の近い順に並ぶ。同じなら始まりの早い順。エピックや親のタスクは、自分と中のものでいちばん近い締め切りで並ぶ（`boardRows`）。
- バーを運ぶと日程が、端をつまむと期間が変わる。日程の無いタスク（それぞれのまとまりの下に並ぶ）は、行を押す・引くと日程が付く。運んでいるあいだに Esc を押すとやめる。
- 枠のいちばん下の「＋ タスクを追加」（「＋ 部署を追加」と同じ場所）で足す。はじめは種別が調査、ステータスが TODO、開始日と終了日が今日になっている（`newTaskDefaults`）。タスク名を押すと編集：手順・参照URL・参照資料・発生した会議・目安時間（分）・期間。
- control + 1 で「オフィス」、control + 2 で「タスク」のタブに切り替える（モーダルか本棚を開いているあいだは切り替えない）。ほかのアプリか macOS が同じキーを使っていると、そちらが優先される（設定ページに出る）。
- control + `;` で、「タスク」のタブに切り替えてタスクを追加する画面を開く（モーダルか本棚を開いているあいだは開かない）。
- ショートカットキー（オフィスを開く・閉じる、一覧で下・上を選ぶ、タブを開く、タスクを追加する）は、設定ページで変えられる。この README には、はじめのキーで書いてある。キーのボタンを押して新しいキーを押す。control・option・command のどれかが要る（F1〜F20 は、選ぶキーのほかは単独でもよい）。このブラウザ・アプリに覚えておき、Mac アプリにも渡す（決まりは `src/domain/shortcuts.ts`、保存は `src/app/shortcuts.ts`）。
- 設定ページ（`#/settings`）は、タブの右の「⚙ 設定」で開く。オフィスの上に全面で重ね、「← 戻る」で元のところへ戻る。control + 1 / 2 でも、戻ってそのタブを開く（`src/app/page.ts`・`src/components/settings/`）。
- 文字の大きさは、設定ページで 小・標準・大・特大 から選ぶ。「オフィス」と「タスク」の一覧に効く（部屋・工場の名札と看板は変わらない）。このブラウザ・アプリに覚えておく（`src/app/textSize.ts`。画面には CSS の `--t` で渡す）。
- タスクの一覧の週・月は、このブラウザ・アプリに覚えておく。見ていた日と行は、「オフィス」のタブに替えて戻っても同じまま（日付が変わったら今日に戻る。`src/app/taskView.ts`）。
- エピックとタスクの欄の右の境目をドラッグすると、欄の幅が変わる（左右の矢印キーでも。ダブルクリックで元の幅）。好きなだけ細くでき、入りきらない文字は「…」で略し、ボタンなどは入りきらないものから隠す。幅は、このブラウザ・アプリに覚えておく（`src/app/taskColumns.ts`）。
- × を押すと、確認なしですぐ消える（編集画面の「削除…」は確認する）。
- control を押したまま `]` で下、`[` で上のタスクを選び、離すとそのセッションを開く（「オフィス」のタブと同じ動き。`src/components/useSessionSwitch.ts`）。選べるのは、表に出ているタスク（エピックは飛ばす）。まだセッションの始まっていないものは、開く代わりに始め方を知らせる。
- 丸を押すとステータスを選び直せる。完了したタスクは、一覧には出ない。期日（終了日）まで残り2日以内の行はオレンジ、過ぎた行は赤くなり、「あと2日」「今日まで」「3日超過」のような札が付く。

### タスクと Claude

担当の Claude（セッション）が仕事をする。タスクを作るときに種別を選び、それでセッションの種類が決まる：**調査＝チャット、作業＝Cowork、実装＝Code**（`src/domain/taskPlan.ts` の `TASK_KIND_LOOK`。画面では「セッションの種類」として、チャット・Cowork・Code から選ぶ）。ボタンを押したときに、種別に合うセッションを発行して紐づける（セッションが始まったあとは、種別を変えられない）（`src/domain/taskWork.ts`）。

| ステータス | ボタン | すること | 工場での動き |
| --- | --- | --- | --- |
| TODO（手順を頼む前） | 手順を作成 | 手書きの手順をもとに、Claude が具体化する。押すとすぐ「作業確認」に変わる。できた手順はタスクに保存する | 部品を台車で運ぶ |
| TODO（頼んだあと）・進行中・レビュー中 | 作業確認 | 紐づいたセッションに移るだけ（指示のコピーや頼み直しはしない）。まだ紐づいていなければ、手順の作成からやり直す：指示を入れたセッションを開き、進行中・レビュー中なら TODO に戻す | 部品を運ぶ・プレス機を動かす・製品を検査する |
| 完了 | なし | 一覧から隠れる | 出荷口から退場する |

編集画面には、もう1つボタンが出る（`otherAction`）。TODO か、まだセッションが紐づいていなければ「作業開始」：手順どおりに作業を頼み、進行中に進む。Claude（Code）が返答の最後に `[作業完了]` と書くと、レビュー中に進む。

- 新しいセッションは、指示を入力欄に入れて Claude Desktop で開く（送信は利用者。Code なら作業フォルダもそこで選ぶ）。どの種類も、送信すると自動で紐づく（だめなときは URL を画面に貼る）。
- すでに始めているセッションは、編集画面の「セッションの URL を登録…」で担当にできる（Jira のチケットも同じ）。ステータスは変わらず、種別はセッションの種類に合わせて変わる。
- すでにあるセッションには、リンクで文章を渡せない。指示をコピーして開くので、貼り付けて送信する。
- 実装（Code）の返答は Claude Code のフック（Stop）で受け取り、手順の保存とステータスの進みに使う。読むのは手順を待っているか進行中のタスクの担当だけ。調査と作業では、作業が終わったことは受け取れないので、レビュー中へは手で進める。
- 調査（チャット）と作業（Cowork）にはフックが無いので、できた手順は Claude Desktop の画面キャッシュに残った会話から5秒ごとに探す（`server/lib/watchSteps.ts`）。読むのは手順を頼んだタスクの会話だけで、頼んだあとの返答の最後が「1.」から始まるコードブロックなら受け取る。Desktop が会話をキャッシュに残すまで遅れることも、残らないこともある。そのときは手順をコピーしてタスクに貼り、保存すると手順ができたことになる（`stepsPasted`）。
- 工場の Claude の名札は、セッション名ではなくタスク名（いくつも受け持っていれば、いちばん進んでいるもの）。タスク名を変えると、開いているほかの画面でもすぐ書き換わる（SSE の `task-changed`）。
- 「タスク」のタブを開くと、オフィスは工場になる（`src/game/world/factoryLayout.ts`・`FactoryFloor.ts`）。完了していないタスクと Jira のチケット（下の「できること」）の Claude だけがいて、作ったばかりでセッションがまだ無いタスクも、❗ の付いた Claude として出る（セッションが始まると、その Claude に入れ替わる）。処理中のあいだは道具が速く動く。Claude を押すとタスクの編集画面が開き、いちばん上の「作業確認」（上の表のボタン）でセッションを開ける。
- 工場の Claude を別の持ち場へドラッグ＆ドロップすると、タスクのステータスが変わる。出荷口の付近で離すと完了。どちらもステータスを変えるだけで、Claude への指示は送らない（指示はボタンで送る）。Esc でやめる。
- 工場の持ち場の空いているところをダブルクリックすると、そのステータスを選んだ状態で「タスクを追加」が開く（エピックの監督室では開かない）。
- 期日（終了日）まで残り2日以内のタスクの Claude は、汗を飛ばしながら急いで働く。過ぎると体が赤く点滅して湯気を噴き、慌てて走り回っては仕事に戻る（`dueOf`）。
- タスクのために始めた Claude（部署の無いもの）は工場だけにいて、オフィスのフロアと一覧には出ない（`taskOnlyIds`）。部署に入れると、部署にも出る。
- 完了すると、Claude は出荷口でお金を受け取り、笑顔で退場する（丸で完了を選んだときも同じ）。
- 受け持ったタスクがすべて完了した未配属の Claude は、「オフィス」のタブのフロアと一覧からもいなくなる（セッションは消さない。完了をやめると戻る）。部署の Claude は部署に残る。
- タスクを消すと、工場の Claude は出荷口から歩いて出ていく（お金は受け取らない）。
- タスクを消してもセッションは残る。ただし、発行してまだ送信していないセッションは一緒に消す。担当の Claude を消しても、タスクは担当なしで残る。

### Claude の会話から、タスクとセッションを操作する（MCP）

Claude に「これを Claude Office のタスクにして」と頼むと、この Mac の中で動く MCP サーバー（`claude/connector/index.mjs`）が API を呼んで追加する。「競合調査のタスクを完了にして」「開発部に Claude を増やして」「このセッションをオフィスから消して」とも頼める。

| ツール | すること |
| --- | --- |
| `create_task` | タスクを1つ追加する |
| `list_tasks` | タスクの一覧（完了は、頼んだときだけ）。手順と参照URL は返さない |
| `update_task_status` | タスク1つのステータスを変える（TODO・進行中・レビュー中・完了）。ID と名前の両方が合うときだけ |
| `list_sessions` | 部署（空席の数つき）とセッションの一覧。セッションの URL と作業フォルダは返さない |
| `create_session` | 部署に新しい Claude を1つ追加する（部署・名前・種類） |
| `delete_session` | セッションを1つ削除する。ID と名前の両方が合うときだけ |

- Claude Desktop：`npm run mcp:pack` で作った `claude/dist/claude-office.mcpb` をダブルクリックして入れる。直したときは、作り直して入れ直す。「すべてのデータへのアクセス権」の警告は、この Mac の中で動く拡張機能すべてに出るもので、下のように絞っていても消えない。
- Claude Code（ターミナル）：このフォルダで `claude mcp add --scope user claude-office -- /bin/bash "$PWD/claude/connector/run.sh"`。
- タスクの種別は Claude が内容から選ぶ。手順・期間・参照URL・会議・目安時間も入れられる。期間を言わなければ日程なし。
- タスクは TODO・担当なしで入り、開いている画面にもすぐ出る（SSE の `task-changed`）。作業は始まらない。
- アプリ（API）が動いている Mac だけで使える。接続先を変えるときは、環境変数 `CLAUDE_OFFICE_PORT`（既定は 8787）。つなげるのは、この Mac の中だけ。
- 権限は、macOS のサンドボックスで必要な分に絞る（`run.sh` → `sandbox.sb`。書いていないことはすべて禁止）。できるのは、Node.js と自分のコードを読むことと、API のポートへの通信だけ。利用者のファイルの読み書き・ほかのプログラムの起動・インターネットへの通信はできず、環境変数も渡さない。絞れているかは `index.test.mjs` で確かめている。`index.mjs` を直接 `node` で動かすと、絞られない。
- ステータスの変更は、一覧の丸で選び直すのと同じ。変えるだけで、担当の Claude に作業は頼まない。Jira のチケットは変えられない。
- セッションは、追加しただけでは始まらない（MCP は Claude Desktop を開けない）。会話に返ってくる `open` コマンドを実行し、開いた画面で送信すると始まり、紐づく。チャットと Cowork が自動で紐づくのは、追加から30分以内に始めたときだけ（過ぎたら URL を貼る）。
- セッションの削除は、オフィスの記録だけ。画面からの削除と同じで、Claude Desktop の会話は残り、自動では入り直さない。Claude には、対象を示して了承を得てから消すように伝えてある。
- 追加・削除は、開いている画面にもすぐ出る（SSE の `session-added`・`session-removed`）。
- タスクのステータスのほかの編集と削除、Jira のチケットの操作、参照資料の添付、セッションの名前の変更・部署の移動はできない。

### 参照資料

タスクの編集画面で、ファイルを選ぶかドロップすると付けられる（`src/domain/taskFiles.ts`）。

- PDF・画像（png / jpg / gif / webp）・Word・Excel・PowerPoint・txt・md・csv。1つ20MB、1タスク10個まで。
- この Mac の `~/Library/Application Support/Claude Office/task-files/<タスクの ID>/` に写しを保存する（`server/lib/taskFiles.ts`）。元のファイルには触らない。名前を押すと開く（PDF・画像・文字は表示、ほかはダウンロード）。
- Code への指示には保存場所を書くので、Claude がそのまま読める。チャットと Cowork にはリンクでファイルを渡せないので、名前だけを書く。送信するときに手で添付する。
- 資料を外すか、タスクを消すと、保存した写しも消える。

## Jira のチケット（「タスク」タブに混ぜて出す）

設定したスペース（旧プロジェクト。いくつでも）で、**自分が担当の、完了していないチケット**を、タスクと同じタイムラインに出す。Jira Cloud だけ。

### 設定

1. https://id.atlassian.com/manage-profile/security/api-tokens で「スコープ付き」の API トークンを作る（`read:jira-work`・`write:jira-work`・`read:jira-user`）。期限は最長1年。
2. 設定ページ（タブの右の「⚙ 設定」）の「Jira 連携」に貼り、「Keychain に保存」を押す。この Mac のログインのキーチェーンに「Claude Office」の名前で入る（`server/lib/keychain.ts`）。変更と削除も同じところでできる。
   - 登録したトークンは、DB・API の返事・ログに出さない。画面で分かるのは、登録してあるかどうかだけ。
   - 前からの `.env` の `JIRA_API_TOKEN` は、Keychain に無いときだけ使う。登録したら、`.env` のその行は消す（自動では消さない）。
   - 同じユーザーで動くほかのプログラムも、macOS の `security` コマンドを使えば読める。
3. 同じ「Jira 連携」で、サイトの URL・スペースのキー・メールアドレスを入れて「接続を確認」→「保存する」。サイトの ID・自分の識別子は Jira から調べる。2つめからは「＋ スペースを追加」。トークンは1つなので、どのスペースも同じ Atlassian アカウントで開けるものにする。同じキーのスペースは、サイトが違っても2つは入れられない（チケットをキーで見分けるため）。
4. 設定したあとは、同じところの一覧の「設定」で、スペースごとに Jira との対応を変えられる（はじめてのときは「接続を確認」のあと。接続先は「接続先」を押すと出る。`validateMapping`。サイトやスペースが違っても、ここで合わせる）。
   - ステータスと持ち場：Jira のステータスごとに、TODO・進行中・レビュー中を選ぶ。はじめは Jira の分類（未着手・進行中）で決まり、変えたものだけを `ticket_connections.status_map` に残す（`stageOf`）。Jira で「完了」に分類されるものは変えられない。
   - 開始日に使う項目：サイトにある日付の項目から選ぶ。はじめは「Start date」か「開始日」。使わなければ、期限だけの1日のバーになる。
   - タスクを Jira に移すとき、はじめに選んでおくチケットの種類（移すときに変えられる）。
   - 別のサイト・スペース・アカウントに変えると、対応ははじめの状態に戻る。
5. 「外す…」で、そのスペースの連携だけを外す（紐付けは消える。Jira のチケットは変わらない）。

### 取得と紐付け

- 起動したときと15分ごと、このアプリから Jira を変えたあと、「今すぐ更新」を押したときに取得する（`server/lib/ticketSync.ts`）。スペースごとに取得し、1つが失敗しても、ほかは続ける。このアプリから変えたあとは、そのスペースだけ。
- 件名・期限・ステータスなどは DB に持たず、サーバーのメモリにだけ置く。DB に残すのは紐付け（`ticket_links`：チケットの ID とキー・種別・担当の Claude）だけ。サーバーの起動後、まだ取得できていないチケットはキーだけを出す。
- 完了した・Jira で消えた・担当が変わった・設定していないスペースに移ったチケットは、紐付けを消す。未配属の担当の Claude もアプリから外す（自動では足し直さない。Claude Desktop の会話は残る）。部署に入れた Claude は残す。同じサイトの、設定してあるスペースのあいだを移ったときは、担当の Claude ごと引き継ぐ。
- 紐付けを消すのは、検索が最後まで終わり、アカウントが設定どおりで、そのチケットを1件ずつ確かめたあとだけ。通信やログインの失敗では消さず、わけを「今すぐ更新」の横に出す。
- 書き込んだ直後の検索には古い結果が出るので、変えたチケットの ID を `reconcileIssues` に入れて取り直す。

### できること

- 工場には、担当のセッションがまだ無いチケットも Claude として出る（`factoryCrew`）。胸に白いひし形の付いた青い服が Jira のしるし。頭などの見た目は種別で始まる種類（実装＝サングラス＋ヘッドホンなど）。セッションが紐づいていなければ、頭の上にオレンジの ❗ を出す（押すとチケットの編集画面）。エピックはセッションが無くてもよいので、❗ を出さない（画面の下を歩く Claude くんも同じ）。「稼働中」の人数には、セッションがあるものだけを数える。
- 階層は、立つところと姿でわかる：エピック＝王冠、タスク＝ふつうの大きさ、サブタスク＝体と道具が小さい。工場の床は、エピックごとの班の帯に分け、あいだを手前と同じベルトコンベアで区切る（`laneShapes`・`crewSpots`。並びは一覧と同じ）。持ち場が横に並ぶときは横の帯、縦に積まれるときは縦の帯になる。エピックの無いチケットとこのアプリのタスクは、最後の班に入る（看板は出さない）。エピックは複数のタスクのまとめなので、持ち場には立たず、自分の班の端の監督室（持ち場が縦に積まれるときは、いちばん上）の指揮台で、指示棒・メガホン・チェック表を持ち替えながら指揮する（ステータスと期日は一覧で見る。エピックがいなければ、監督室も出さない）。サブタスクは親のタスクのすぐ手前に並べ、線で結ぶ。親と違うステータスなら、同じ帯の中の自分の持ち場にいて、点線でつなぐ（`src/domain/ticketFamily.ts`）。親が自分の担当でない（または完了した）ときは、半透明で足の無い、宙に浮くゴーストの Claude で出す。押すと Jira で開き、動かすことはできない。
- 一覧では、Planyway のサブグループのように、エピックを左の欄に出し、その中にタスクとサブタスクを字下げして並べる（`boardRows`・`boardGroups`）。左の帯の色は、工場の線と同じ。エピックの期間は、いちばん上の細い行で変える。エピックの欄には、期日と、下にあるタスク・サブタスクのうち完了した数を出す。自分の担当でないものや完了したものも、件数のためだけに Jira から取得して数える（`fetchEpics`・`epicProgress`。内訳は、件数にカーソルを乗せると出る）。エピックの無いチケットは「エピックなし」、Jira 以外は「このアプリのタスク」として下にまとめる。チケットが1つも無ければ、左の欄は出さない。日程の無い親は、子のいちばん早い開始日で並べる。親のタスクが自分の担当でないサブタスクは、その上のエピックまではたどらない。
- 件名・期限（スペースに項目があれば開始日も）を変える。バーを運んでもよい。期限だけのチケットは1日のバー、期限の無いチケットは日程なしになる。Jira の編集画面に開始日の項目が無いスペースでは、期限だけを変えて知らせる（`editWithoutStart`）。
- 一覧の上の「Jira」の札で、Jira のステータス（BACKLOG・To Do など）ごとに表示・非表示を切り替えられる（`ticketStatuses`・`shownTasks`）。このアプリのタスクは、いつも出す。エピックは、中に出すものがあれば見出しとして残す。隠したチケットの Claude は、工場からも外れる（`useFactoryTasks`。隠した親との線も消える）。
- 丸を押すと、いま選べる Jira のステータスが出る（解決状況などの入力が要るものは、Jira で変える）。工場で Claude を動かしたときも、ここで選ぶ。工場の持ち場は、設定の「ステータスと持ち場」で決まる（はじめは、Jira の「進行中」に分類されるものは、名前がレビュー中でも進行中に置く）。
- 「作業開始」で、説明文を Jira から取って指示に入れ、種別に合うセッションを1つ発行して紐づけ、Jira を進行中にする。行き先が1つに決まらないときは、画面で選ぶ。そのあとのステータスは自動では動かさない。「手順を作成」は無い（手順の保存先が無いため）。エピックには「作業開始」も出さない（始まったセッションがあれば「作業確認」は出る）。
- 削除は、確認のうえ Jira からも消す（元に戻せない）。サブタスクがあれば、確認の画面に一覧を出し（ほかの人の担当や完了したものも含む）、親ごと消す。確認したあとにサブタスクが変わっていたら、何も消さずに知らせる（`deleteTicket`）。
- タスクの編集画面の「Jira に移す…」で、タスクを自分が担当のチケットにする。スペースと種類（はじめは、設定で選んだもの）を選ぶ。エピックはそのまま作り、タスクは親のエピックを選べ（選ばなくてもよい）、サブタスクは親のタスクを必ず選ぶ。親は、同じスペースのものを件名の言葉か番号で探す（`ticketParents.ts`。自分の担当でなくてもよい。新しく変わった順に50件までで、完了したものは番号を入れたときだけ出る）。手順・参照URL・会議・目安時間・期間は説明文に入り、参照資料はチケットに添付する。すべて添付できたらタスクと、この Mac の資料の写しを消し、種別と担当の Claude を紐付けに引き継ぐ。途中で失敗したら、作りかけのチケットを消して、タスクを残す。移せたら、工場の Claude は試着室のカーテンの中で、その場で Jira の青い服に着替える（セッションがまだ無ければ、体の色も青になる。ほかの画面にも SSE の `task-moved` で伝わる）。

## 未配属（Claude Desktop からの自動の同期）

このアプリにいないセッションは、オフィスを開いたときに自動で足され、部屋の外の通路と、部屋のあいだのすきまを歩き回る（部屋には入らない。`src/domain/hallWalk.ts`）。

- 開いたときのほか、戻ってきたときと、開いているあいだは1分ごとに、Claude Desktop の一覧との差分を読む。チャット・Cowork・スケジュールのタスク・Code（この Mac とクラウド）が対象。スマホで作ったものも、Claude Desktop の一覧に出ていれば入る。
  - 直近7日に動いたものだけを足す（`SYNC_DAYS`。スケジュールのタスクは日数に関係なく足す）。
  - 一覧は Claude Desktop の画面キャッシュ（`~/Library/Application Support/Claude/IndexedDB`）から読む。Claude Desktop を起動していないと新しくならない。公開された仕様ではないので、Desktop の更新で読めなくなることがある（そのときは画面で知らせる）。Cookie などのログイン情報は読まない。
- 部署の部屋へドラッグ＆ドロップすると、その部署に入る（つまんでいるあいだは足をバタバタさせる。Esc でやめる）。承認待ち・回答待ちのあいだは立ち止まる。
- 名前は Claude Desktop のタイトル（まだ無ければ作業フォルダの名前）。手で名前を変えるまで、Desktop のタイトルに合わせ続ける。タイトルは Desktop がこの Mac に保存している記録（`~/Library/Application Support/Claude/claude-code-sessions`）から読む。公開された仕様ではないので、読めなければフォルダの名前のままになる。
- 足さないもの：ターミナルで始めたセッション、スケジュールのタスクが動かした1回ごとのセッション、アーカイブ済み・一時チャット、このアプリから削除したことのあるセッション（`dismissed_sessions`）。

## 未読の返答

頼んだ作業に返答があり、まだ見ていないセッションに印を出す。作業中のあいだは出さない。

| 場所 | 印 | 押したとき |
| --- | --- | --- |
| 連携セッションの一覧 | 青い点 | そのセッションを開く |
| オフィスの Claude | 白い「...」の小さな吹き出し | そのセッションを開く |
| 画面の下を歩く Claude くん（Mac アプリ） | 白い「....」の吹き出し（1セッションに1つ） | そのセッションを開く |

- 未読かどうかは Claude Desktop の記録（チャットの見た時刻、Cowork・クラウドの Code の未読フラグ、この Mac の Code を表示した時刻）から、3秒ごとに決める。Desktop で直接読んでも消える。スケジュールのタスクは、未読かどうかに関わらず、最後に始まった回（実行中も含む）を開く。Cowork で動いた回は Claude Desktop の一覧から見つける。チャットで動いた回は一覧に載らないので、Desktop で一度開いた記録を、タスクの最後の起動時刻と照らし合わせて見つけ、`reads.json` に覚えておく。最後に起動した回が見つからなければ（まだ開いていないチャットなど）、古い回ではなくスケジュールの画面を開く（`src/domain/latestRun.ts`）。
- この Mac の Code は表示した瞬間しか記録されないので、最後に表示したセッションに返答が来て、Claude Desktop がいちばん手前にあれば、見ているものとして既読にする。
- このアプリから開いた時刻は `~/Library/Application Support/claude-company/reads.json` に持つ（`UNREAD_FILE` で変えられる）。
- ターミナルで動かしている Claude Code は、見たかどうかの記録が無いので対象外。

## Mac アプリ（`mac/`）

普段はドット絵の Claude くんが画面の下を歩き、クリックするとポンっと飛び上がり、オフィスがすぐ開きます。閉じるとすぐ消えて、Claude くんが上から降りてきます。

```bash
npm run app:install       # ~/Applications/Claude Office.app を作る（Xcode のコマンドラインツールが必要）
```

- option + スペースで、どのアプリを使っていても開く・閉じる。キーは設定ページの「ショートカットキー」で変える。
- 開くときは、いつも画面の右端に出る（Dock が右にあれば、そのすぐ横）。大きさと上下の位置は、前回のまま。
- 閉じる・しまうボタン（⌘W / ⌘M）で Claude くんに戻る。Dock のアイコンや ⌘0 でも開く。Claude くんの右クリックから終了できる。マウスを乗せると、立ち止まり、にっこりしてハートを浮かべる。
- 歩く合間に、3〜7分おき（ならすと5分に1回）のでたらめな間隔で、仕事・コーヒー・DJ・バスケ・スノーボード（オーリー540 とオーウェン）を始める（4〜14秒ほど。続けて同じものにはしない）。マウスを乗せるか、新しい吹き出しが出るとやめる。「視差効果を減らす」がオンなら、速く動くバスケとスノーボードはしない。
- 対応が要るセッション（🙋 承認待ち・❓ 回答待ち・❗ 未紐づけ）と未読の返答（「....」）は、1つずつ吹き出しになって Claude くんのまわりを囲む。吹き出しを押すとそのセッション、体を押すとオフィスが開く。14 を超えた分は「+3」のようにまとめる。
- 開いたオフィスは常に手前に出る。「表示 > 常に手前に表示」（⌘T）で切り替える。⌘R で読み込み直す。
- 画面（アプリ専用のポート 5273）と API（8787）のサーバーが止まっていれば、アプリが起動する。アプリを終了すると、アプリが起動した分だけ止まる。
- `main.swift`＝ウインドウ・サーバー・メニュー、`pet.swift`＝歩く Claude くん（開くときに飛び上がり、閉じるときに降りてくる動きも）、`acts.swift`＝仕事や遊びの動きと小道具、`sprite.swift`＝Claude くんのドット絵（アイコンにも使う）、`hotkey.swift`＝ショートカット、`behind.swift`＝オフィスを手前に残したままセッションを開く。
- サーバーのログは `~/Library/Logs/claude-company/server.log`。
- 画面のコードの変更はそのまま反映される。作り直しが要るのは、`mac/` を変えたときと、プロジェクトのフォルダを移したとき。

## API（`server/`、Koa + SQLite）

- `server/index.ts` … Koa アプリ（ログ・エラー処理・アクセスの確認・JSON ボディ・ルーター）。フックは `server/lib/hookServer.ts` が別に受ける
- `server/router.ts` … 親ルーター（`/api`）。下の2つを統合する
  - `server/routes/api_router.ts` … 画面向けの API（実装は `server/api/**`、1ファイル1関数）
  - `server/routes/ticket_router.ts` … Jira のチケットの API
- `server/routes/webhook_router.ts` … Claude Code のフック（実装は `server/webhooks/**`）
- `server/lib/` … 共有部品（SSE の配信ハブ、フックのログ、レスポンスの補助）

| メソッド | パス | 内容 |
| --- | --- | --- |
| GET | `/api/health` | DB 接続確認 |
| GET / POST | `/api/tickets`・`/api/tickets/sync` | 取得済みの Jira のチケットと取得の様子 / いますぐ取得する |
| PATCH / DELETE | `/api/tickets/:id` | 件名・日程・種別を変える / Jira からサブタスクごと消す（`?subtasks=ID,ID` は確認したサブタスク。いまの Jira と違えば 409） |
| GET | `/api/tickets/:id/subtasks` | 一緒に消えるサブタスク |
| GET / POST | `/api/tickets/:id/transitions` | 選べるステータス / ステータスを変える `{ moveId }` |
| PUT | `/api/tickets/:id/claude-session` | 担当に、すでにあるセッションを紐づける `{ url }`（`/api/tasks/:id/claude-session` と同じ。Jira は変えない） |
| GET / POST | `/api/tickets/:id/prompt`・`/api/tickets/:id/start` | 貼り付ける指示 / Claude に頼む |
| POST | `/api/tasks/:id/move-to-ticket` | タスクを Jira に移す `{ connectionId, issueTypeId, parentId }`（スペースが1つなら `connectionId` を、設定の種類でよければ `issueTypeId` を省ける。`parentId` はサブタスクなら要る） |
| GET / POST | `/api/ticket-connections` | Jira のスペースの接続設定の一覧 / 追加 |
| PUT / DELETE | `/api/ticket-connections/:id` | 接続設定を変える / 連携を外す |
| GET | `/api/ticket-connections/:id/issue-types` | 作れるチケットの種類と、設定の種類 `{ types, firstId }` |
| GET | `/api/ticket-connections/:id/parents?issueTypeId=&q=` | その種類の親にできるチケット（担当は問わない） |
| POST | `/api/ticket-connections/test` | 保存せずに確かめる |
| PUT / DELETE | `/api/ticket-token` | Jira の API トークンを Keychain に登録する `{ token }` / 消す |
| GET | `/api/departments` | 部署一覧（紐づく Claude プロジェクトの URL `claudeProjectUrl` 付き） |
| PUT | `/api/departments/:id/claude-project` | Claude（chat/cowork）のプロジェクトを紐づけ `{ url }`（`https://claude.ai/` で始まる URL）。`{ url: null }` で解除。別の部署に紐づいていれば 409 |
| POST | `/api/departments` | 部署の作成 `{ name }`。並び順（空いている最初の場所）・色・台本はサーバーが自動で決める |
| DELETE | `/api/departments/:id` | 部署の削除。その部署のセッションも消える（Claude Desktop 側は消えない） |
| PUT | `/api/departments/order` | 部署の並び替え `{ ids }`（今ある部署の ID をすべて、新しい順に）。部署一覧を返す |
| PATCH | `/api/departments/:id` | 部署名の変更 `{ name }`（前後の空白を除いて1〜20文字） |
| GET | `/api/sessions` | セッション一覧 |
| POST | `/api/sessions` | セッション（Claude）作成 `{ title, departmentId, kind?, status?, url? }`。title は Claude の名前（1〜20文字）、色はランダム。departmentId が `null` なら未配属。kind は `code` / `chat` / `cowork` / `scheduler`（紐づくまで種類なしで保存する）。種類があれば、紐づけの目印 `linkToken` と、Claude Desktop で始めるリンク `openUrl` を返す。部署が満席=10件なら 409 |
| PATCH | `/api/sessions/:id` | Claude の名前の変更 `{ title }`（1〜20文字） |
| PUT | `/api/sessions/:id/claude-session` | Claude（chat/cowork）のセッションを紐づけ・付け替え `{ url }`（`https://claude.ai/` で始まる URL）。`{ url: null }` で解除。別の Claude に紐づいていれば 409 |
| DELETE | `/api/sessions/:id` | セッション削除 |
| POST | `/api/hooks` | Claude Code のフックの受け口（フックの JSON をそのまま送る。Unix ソケット `hooks.sock` だけで、ポートでは受けない）。状態を更新して画面に通知 |
| POST | `/api/sessions/sync` | Claude Desktop の一覧と見比べて、いないセッションを未配属として足す。`{ added, listRead }` を返す。`{ opened: true }`（オフィスを開いたとき）なら、Desktop で消えたセッションも外す |
| GET | `/api/attention` | Claude くんのまわりに出す吹き出し `{ items }`。利用者の対応を待っているセッション（急ぐ順）と、未読の返答があるセッション（新しい順） |
| POST | `/api/sessions/:id/read` | このアプリから開いたセッションを、読んだことにする |
| PUT | `/api/sessions/order` | 一覧での並び替え `{ ids }`（同じ部署か、未配属のセッションの ID を、新しい順に）。並び替えたセッションを返す |
| PUT | `/api/sessions/:id/department` | セッションを部署に入れる・別の部署へ移す `{ departmentId }`。`null` なら部署から外して未配属にする（まだ始まっていなくて、タスクも無ければ 409）。満席・すでにその部署にいるなら 409 |
| GET | `/api/events` | 画面が受け取る状態変化の通知（Server-Sent Events） |
| GET | `/api/scenarios` | 台本 |
| GET | `/api/tasks` | タスク一覧（作った順） |
| POST | `/api/tasks` | タスクの作成 `{ title, kind, status?, startDate?, endDate?, refUrl?, meeting?, minutes?, steps?, sessionId? }`。日付は `YYYY-MM-DD` で、開始日と終了日をそろえて送る（日程なしなら両方 null） |
| PATCH | `/api/tasks/:id` | タスクの編集（送った項目だけ更新） |
| PUT | `/api/tasks/:id/status` | ステータスだけを変える `{ status }`（`todo` / `doing` / `review` / `done`）。MCP が鍵なしで使う |
| DELETE | `/api/tasks/:id` | タスクの削除（参照資料も消える） |
| POST | `/api/tasks/:id/files?name=…` | 参照資料を1つ足す。本文はファイルそのもの（`application/octet-stream`）。大きすぎれば 413、10個を超えれば 409 |
| GET | `/api/tasks/:id/files/:fileId` | 参照資料を開く |
| DELETE | `/api/tasks/:id/files/:fileId` | 参照資料を消す |
| POST | `/api/tasks/:id/start` | 担当の Claude に頼む`{ job? }`（steps=手順の具体化。TODO か、セッションが紐づいていないタスク。TODO に戻る / work=作業。省略すると、TODO で手順がまだなら steps）。担当がいなければ、種別に合うセッションを発行する。開くリンク `openUrl` を返す。完了なら 409 |
| PUT | `/api/tasks/:id/claude-session` | 担当に、すでにあるセッションを紐づける `{ url }`（`https://claude.ai/` で始まる URL）。担当がいなければ作り、種別を URL の種類に合わせる。もう紐づいていれば付け替える。完了している・URL が別の Claude のものなら 409 |
| GET | `/api/shelf-items` | 全部署の本棚の資料 `{ id, departmentId, title, url }`（足した順） |
| POST | `/api/shelf-items` | 部署の本棚に資料を足す `{ departmentId, title, url }`。名前は1〜80文字、URL は http(s) で2000文字以内 |
| PUT | `/api/shelf-items/:id` | 資料の名前と URL を変える `{ title, url }` |
| DELETE | `/api/shelf-items/:id` | 資料を本棚から削除（リンク先は消えない） |
| GET | `/api/products` | プロダクト一覧（部署 ID `departmentId`、目標売上 `targetRevenue`、`url`、費用 `costs[]`・売上実績 `sales[]`（各 `{ id, item, amount }`、追加順）付き） |
| POST | `/api/products` | プロダクトの作成 `{ departmentId, name, description?, targetRevenue?, url? }`。名前は1〜40文字、詳細は5000文字以内、目標売上は0以上の整数、URL は http(s)。部署の中で最後に並ぶ。部署内で同名なら 409 |
| PATCH | `/api/products/:id` | プロダクトの編集（送った項目だけ更新）。同名なら 409 |
| DELETE | `/api/products/:id` | プロダクトの削除（費用・売上実績も消える） |
| POST | `/api/products/:id/costs`・`/sales` | 費用・売上実績の行を追加 `{ item, amount }`（項目は1〜40文字、金額は0以上の整数） |
| PATCH | `/api/products/:id/costs/:rowId`・`/sales/:rowId` | 行の編集 `{ item, amount }` |
| DELETE | `/api/products/:id/costs/:rowId`・`/sales/:rowId` | 行の削除 |

初期データは `src/domain/seedData.ts` と `src/domain/scenarios.ts`（フロントのモックと共通）。プロダクトの初期データはない。

## Claude の状態（フック連携）

各 Claude は、紐づいたセッションの状態に合わせて絵文字と仕草が変わる。状態は Claude Code のフックで更新し、画面にはリアルタイムに届く。

| 状態 | 切り替えに使うイベント | 見た目 |
| --- | --- | --- |
| 処理中 | UserPromptSubmit / PreToolUse / PostToolUse | 部屋を歩き回り、部署の台本に合わせて本棚・キャビネット・ホワイトボードの前へ行って使う |
| 承認待ち | PermissionRequest、Notification の permission_prompt | 🙋 立ち止まって、ときどき跳ねる |
| 回答待ち | Notification の elicitation_dialog / agent_needs_input | ❓ 立ち止まって、ゆっくり上下する |
| 待機中 | Stop / SessionStart | 部屋を歩き回る |
| セッション未作成 | セッションの URL がない（Claude Code とも未連携） | 赤い ❗ の吹き出しで、ぴょんと跳ねる |
| Claude Code 未連携 | URL はあるが、フックのイベントをまだ受け取っていない | 部屋を歩き回る |

- **Claude Code との連携**：自動で行う。このアプリから始めたセッションは最初のメッセージの目印で、Claude Desktop で始めたものは未配属として足すときに結びつく。`session_id` を `sessions.claude_code_session_id` に保存し、以降そのセッションのフックでこの Claude の見た目がリアルタイムに変わる。
  - フックが送る `session_id` はローカルの Claude Code のセッション ID で、claude.ai の URL（`/code/cshk_…`）には含まれないため、URL だけでは結びつけられない。
- フックの対象は `?session=` → 連携した Claude Code のセッション ID → `session_id` を URL に含むセッション、の順に探す。
- フックのイベントを一度でも受け取ったセッションは「連携済み」（`sessions.last_hook_at`）になり、以降は上の状態どおりに動く。
- 一覧の行にも状態を表示する（セッションが無ければ「未紐づけ」）。
- 直近に届いたフックは `GET /api/hooks/recent` で確認できる（デバッグ用。画面のポートから開く：`http://localhost:5273/api/hooks/recent`）。
- chat にはフックがなく、Cowork は `~/.claude/settings.json` を読まない（VM 内で動く）ため、状態を送れるのは Claude Code のセッションだけ。
- フックの設定例は `hooks/claude-code-hooks.example.json`。Claude Code の設定（`~/.claude/settings.json` やプロジェクトの `.claude/settings.json`）の `hooks` に入れると、各イベントの JSON が `POST /api/hooks` に届く。
- どの Claude の状態かは、フックの `session_id` を URL に含むセッションで決める。合わない場合は フックの URL を `http://localhost/api/hooks?session=<このアプリのセッション ID>` のように変えて明示する。
- 試すとき: `curl --unix-socket ~/Library/Application\ Support/claude-company/hooks.sock -X POST 'http://localhost/api/hooks?session=planning-1' -H 'content-type: application/json' -d '{"hook_event_name":"PermissionRequest"}'`

## 吹き出し（利用者の対応が要るときだけ）

処理中・待機中など、対応の要らないときは吹き出しを出さない。

| Claude | 吹き出し | 押したとき |
| --- | --- | --- |
| 承認待ち・回答待ち | 🙋・❓ | その Code セッションを開く。Desktop のセッションなら `claude://code/continue?session=local_…`、ターミナルのセッションなら `claude://resume?session=<ID>` |
| セッション未紐づけ | ❗（赤） | セッションを紐づける画面を開く |

Mac アプリでオフィスを閉じているあいだは、画面の下を歩く Claude くんのまわりに、対応待ちのセッションの数だけ同じ印の吹き出しを出す（3秒ごとに確かめる）。

吹き出しと中の印はドット絵で描く（オフィスは `src/components/floor/pixelMarks.ts`、Claude くんは `mac/sprite.swift` の `Glyph`。❗ の高さのほかは、両方を同じ絵にそろえる）。

吹き出しが無いときにセッションを開くには、フロアの下の連携セッションの一覧で行を押す（オフィスの Claude を押しても何も開かない）。

Desktop の Code セッション ID（`local_…`）は、フックの送信先 URL の `?host_session=${CLAUDE_CODE_HOST_SESSION_ID}` で届き、`sessions.claude_desktop_session_id` に保存する。

## セッションを増やす（Claude Desktop で始める）

部署のメニューの「セッションを追加」で、Claude の名前と種類（Code / チャット / Cowork / スケジュール）を選ぶ。
Claude Desktop に新しいセッションを開き、最初のメッセージを入力欄に入れる（送信は利用者が押す）。

| 種類 | 開くリンク | 紐づけ（DB の `url`） |
| --- | --- | --- |
| Code | `claude://code/new?q=…` | 最初のメッセージの末尾に目印 `[claude-office:<token>]` を入れる。送信されると UserPromptSubmit のフックの `prompt` に目印が載るので、そのセッションに自動で紐づけ、`url` に `claude://code/continue?session=local_…`（Desktop の ID が無ければ `claude://resume?session=<session_id>`）を書き込む。連携（`claude_code_session_id` など）と状態も同時に設定し、画面には `session-linked` で通知する |
| チャット | `claude://claude.ai/new?q=…&surface=chat` | 送信されたら、Desktop の一覧から始まった会話を見つけて `url` に書き込む（下の「チャット・Cowork の紐づけ」）。だめなときの URL の貼り付け欄もある |
| Cowork | `claude://cowork/new?q=…` | チャットと同じ |

- 作業フォルダは指定しない（Desktop 側で選ぶ）。
- チャットを部署のプロジェクトの中で始めることはできない（Desktop のリンクにプロジェクトを指定する引数が無い）。
- 目印は紐づいたら消える（`sessions.link_token`）。待つ画面を閉じても、Claude のメニューの「セッションを紐づける」から後で貼れる。

### チャット・Cowork の紐づけ

チャットと Cowork にはフックが無いので、始まった会話を Claude Desktop の一覧から見つけて紐づける（`server/lib/autoLink.ts`）。準備は要らず、最初のメッセージに目印も入れない。

- ボタンで Desktop を開いたあと30分のあいだ、同じ種類で増えた会話を選ぶ（`openedItem`）。そのあいだに同じ種類の会話を別の用事で始めると、そちらを選ぶことがある。
- 1つに決められないときは紐づけない（URL を貼る）。
- 待っている途中でサーバーを再起動すると、待つのをやめる。

## セッションの種類による見た目

| 種類 | 判定 | 見た目 |
| --- | --- | --- |
| Claude Code | `url` が `https://claude.ai/code/…`・`claude://code/…`・`claude://resume…`、またはフックのイベントを受け取ったことがある（`last_hook_at` あり） | サングラス＋ヘッドホン |
| Claude（チャット） | `url` が上記以外の claude.ai の URL（`/chat/…` など） | 装飾なし |
| Cowork | `url` が `https://claude.ai/cowork/…` | メガネ |
| スケジュール | `url` が `https://claude.ai/scheduled-task/…`（Claude Code と連携していても優先） | Claude 型のロボット。Cowork で動くものはメガネもかけ、チャットで動くものはかけない。どちらで動くかは、見つけた最新の回の URL、無ければ Claude Desktop の一覧に付いた印から決める（`src/domain/latestRun.ts`） |
| 未紐づけ | `url` なし | 作成時に選んだ種類（`sessions.kind`）の見た目。種類が無ければ装飾なし |

Claude Code と URL の両方に当てはまるときは Claude Code を優先する。体の色は Claude ごとにランダム。

## データモデル

```
departments（部署 = 画面の1部屋）
   │  claude_project_url: 紐づく Claude（chat/cowork）プロジェクトの URL（https://claude.ai/…、UNIQUE、未紐づけなら NULL）
   │ 1
   │      sessions.department_id  NULL なら未配属 / ON DELETE CASCADE
   │ *
sessions（セッション = 部屋を歩く Claude 1体）
      title: Claude の名前（1〜20文字）
      color: Claude の体の色（作成時にランダム）
      url: 紐づく Claude（chat/cowork）セッションの URL（UNIQUE、未紐づけなら NULL）
      status: idle / processing / awaiting_approval / awaiting_input（フックで更新）
      last_hook_at: フックを最後に受け取った時刻（NULL なら Claude Code と未連携）

departments
   │ 1
   │      products.department_id  NOT NULL / ON DELETE CASCADE
   │ *
products（プロダクト = 部署の子）
      name: 部署内で UNIQUE（department_id, name）、1〜40文字
      description: 詳細（長文、5000文字以内） / target_revenue: 目標売上（円） / url
      icon（既定 📦） / sort_order
   │ 1
   │      product_costs.product_id / product_sales.product_id  NOT NULL / ON DELETE CASCADE
   │ *
product_costs（費用）・product_sales（売上実績）
      item: 費用項目 / 売上項目（1〜40文字） / amount: 金額（円、0以上）

departments
   │ 1
   │      shelf_items.department_id  NOT NULL / ON DELETE CASCADE
   │ *
shelf_items（本棚の資料 = 部署の子）
      title: 資料の名前（1〜80文字） / url: 開く URL（http(s)、2000文字以内）

tasks（タスク）
      session_id（担当の Claude）  NULL 可 / ON DELETE SET NULL
      kind: 種別 research（調査）/ work（作業）/ build（実装） / title: 1〜80文字 / status: todo / doing / review / done
      steps: 手順（5000文字以内） / ref_url: 参照URL / meeting: 発生した会議（100文字以内） / minutes: 目安時間（分。NULL 可）
      start_date / end_date: 期間（両端の日を含む。日程なしなら両方 NULL）
      steps_asked_at: 手順の具体化を頼んだ時刻（できたか、TODO を出たら NULL） / steps_ready: 手順ができている
   │ 1
   │ *
task_files（参照資料。中身は Mac の中のファイル）
      name: ファイル名 / size: 大きさ（バイト）

ticket_links（Jira のチケットとの紐付け。中身は持たない）
      connection_id（ON DELETE CASCADE） / issue_id（connection_id との組で UNIQUE） / issue_key / kind: 種別（tasks と同じ） / session_id（担当の Claude）  NULL 可 / ON DELETE SET NULL
ticket_connections（Jira の接続設定。1スペースに1行。API トークンは Keychain）
      site_url / cloud_id / space_id / space_key（UNIQUE） / account_email / account_id / issue_type_id / start_date_field_id（NULL 可）
```

- 部署を削除すると、その部署のセッションとプロダクトも消える。
- プロダクトは、その部署のメニューに並ぶ。押すと詳細が開く。
  - 「＋ プロダクトを追加」で作成、プロダクトを押すと詳細（詳細・URL・目標売上・費用合計・売上合計、編集・削除）。
  - 費用合計・売上合計を押すと内訳。行は1行ずつ追加・編集・削除し、操作のたびに保存する。
  - DB に繋がらない（モック表示の）ときは保存できない。
- 部屋の本棚を押すと、その部署の本棚（資料の一覧）が浮かんで開く。資料は URL で、1つの部署にいくつでも置ける。「＋ 資料を追加」で名前と URL を入れ、✎ で編集、🗑 で削除する。資料を押すと、既定のブラウザで開く。×・Esc・本棚の外を押すと閉じる。
- フロアの部屋の看板（部署名）を押すか、一覧の部署名を右クリックすると、その場所に部署のメニューが浮かぶ（`src/components/FloatingMenu.tsx`）。以下の部署の操作はここで行う。上下キーでも選べ、Esc かメニューの外を押すと閉じる。
- 一覧の部署名を押すと、紐づいた Claude（chat/cowork）のプロジェクトを Claude Desktop で開く（`https://claude.ai/<パス>` を `claude://claude.ai/<パス>` にして開く）。
  - 未紐づけなら、部署のメニューに「プロジェクトを紐づける」が出る。押すと Claude Desktop のプロジェクト一覧（`claude://claude.ai/projects`）を開き、アプリに URL の入力欄を出す。プロジェクトの URL を貼ると `departments.claude_project_url` に保存し、そのプロジェクトを開く。
  - プロジェクトの自動作成はしない（claude.ai のプロジェクト作成には公開 API がなく、ログイン情報が必要なため）。
- 始めるときのメッセージ「（部署名）の「〇〇」として作業を始めます。」の〇〇が、セッションの名前になる（`nameFromPrompt`）。送信する前に書き換えると、紐づいたときに名前も変わる（20文字を超えたら「…」で略す）。チャットと Cowork は Claude Desktop の記録から読むので、少し遅れるか、読めなければ元の名前のまま。スケジュールは変わらない。
- 追加した Claude の体の色はランダム。Claude のメニュー → 「名前を変更」で名前を変えられる。
- Claude のメニュー → 「セッションを削除」で、確認のうえセッションを削除する（Claude も消える）。
  - Claude Desktop 側（chat / Cowork）のセッションは自動では削除できない（削除用のリンクがなく、claude.ai の削除にはログイン情報が必要なため）。紐づいていれば削除後に Claude Desktop でそのセッションを開くので、そこで手動で削除する。
- 逆に、Claude Desktop で消したセッションは、次にオフィスを開いたときに外れる（画面が見えるようになってから数秒。`server/lib/desktopRemoved.ts`）。
  - Desktop の一覧に載っているのを一度見たものが、同じ一覧からいなくなり、5秒後に読み直してもいなければ外す。一覧が空・読めない・別のアカウントのときは何もしない。見たものは `~/Library/Application Support/claude-company/seen.json` に覚える（`DESKTOP_SEEN_FILE` で変えられる）。
  - チャット・Cowork は Desktop の画面キャッシュから見るので、Desktop がそれを書き換えるまで遅れる。チャットはアーカイブしたときも外れる（削除と見分けられない）。Code はアーカイブしても残る。
  - クラウドの Code は、終わっただけでも一覧から消えるので対象にしない。
- セッションの一覧の行か、オフィスの Claude を右クリックすると、その場所に Claude のメニューが浮かぶ（オフィスの Claude は、ふつうに押しても何も開かない）。「タスク」のタブの工場の Claude では出ない。紐づいたセッションは、行を押せば Claude Desktop で開く。
- 未紐づけの Claude のメニュー → 「セッションを紐づける」（行か ❗ を押しても同じ）で、すでにあるセッションの URL（`https://claude.ai/…`）を貼って紐づける。部署のプロジェクトは要らず、未配属の Claude でも使える。この Mac の Code のセッションには claude.ai の URL が無いので、最初のメッセージの目印で紐づける。
- もう紐づいている Claude のメニュー → 「セッションを付け替える」（タスクの担当なら、編集画面の「セッションを付け替える…」でも）で、別のセッションの URL に替えられる。一覧のアイコンとフロアの服は URL の種類（`/chat/`・`/cowork/`・`/scheduled-task/`・`/code/`）に合わせて変わり、フロアの Claude はその場で着替える。Claude Code との連携は外れ、名前・部署・タスクはそのまま。前のセッションは Claude Desktop に残るが、未配属の Claude としては戻ってこない（`dismissed_sessions` に覚える。URL を貼れば、また紐づけられる）。この Mac の Code だけは、貼れる URL が無いので未配属に戻ってくる。
- 部署のメニューの「セッションを追加」で、部署の部屋に Claude が増える（1部署10席まで。満席なら押せなくなる）。
- 部屋の何もないところをダブルクリックすると、種類（チャット・Cowork・スケジュール・Code）を選ぶメニューが浮かび、選ぶとその部署にセッションが1つ作られて、押した場所に現れる。部屋の外の通路なら、部署に属さない（未配属の）ものになる。名前は「Claude」「Claude 2」…で、Claude Desktop が開くので、入力欄のメッセージを送信すると始まる。スケジュールは、作る画面を直接開くリンクが無いので Cowork に頼む形で開き、できたスケジュールが紐づく（頼んだ Cowork の会話は、同期で未配属に入る）。「タスク」のタブの工場では作らない。
- 一覧の枠のいちばん下の「＋ 部署を追加」（「オフィス」のタブのときだけ出る）で部署（部屋）を増やせる。部屋は並び順に左上から右へ並ぶ。部屋の幅は人数で決まり（5人ごとに1カラム）、段の余りは混んでいる部屋を広げて埋める。カラムの数は、フロアの枠の幅に入る範囲で、余りが少なくなるように決まる（`src/domain/floorPlan.ts`）。連携セッションの一覧の枠も、同じ決め方で並べる。
- Claude をドラッグして別の部署の部屋で離すと、その部署へ移る。部屋の外の通路で離すと、部署から外れて未配属になる（タスクを受け持っていれば「タスク」のタブの工場だけに出る。セッションは消えない）。まだセッションが始まっていない Claude は、タスクを受け持っていなければ外せない。
- オフィスの右下の出口（右の壁の扉と、床の「EXIT」のタイル）へ Claude をドラッグして離すと、削除の確認が開く（一覧の右クリックの「セッションを削除」と同じ）。やめると、Claude は元の部屋に残る。
- 削除した Claude は、部屋の入口と通路を通って、出口から歩いて出ていく（`exitRoute`。一覧と席からは、すぐ外れる）。段いっぱいに広がった部屋が途中にあると、その中を通り抜ける。部署ごと削除したときは、歩かずに消える。
- Claude にカーソルを乗せると、歩くのや仕事をやめ、こちらを向いて笑顔になる（「タスク」のタブの工場でも同じ）。カーソルを外すと、続きから動く。
- ドラッグして離した Claude は、その場所にぽんっと現れる（家具や壁の上なら、いちばん近い歩けるところ）。Esc でやめたときや移せなかったときは、元の場所へ走って戻る。
- ドラッグ以外で部署に入った Claude は、部屋の入口（手前の中央）から歩いて入ってくる（画面を開いたときに、もういる Claude は除く）。
- 部屋には、部署ごとに違うラグと家具（ソファ・水そう・自販機など）が置かれる。部署の ID から決めるので、作成時にランダムに決まり、そのあとは変わらない（`src/domain/roomDecor.ts`、絵は `src/game/world/furniture.ts`）。
- 手の空いている Claude は、ときどき2人で近寄って話す（部屋ごとと、通路で1組まで。`src/game/scenes/Chats.ts`）。仕事や承認待ちが入ればすぐやめる。吹き出しは対応が要るときだけのものなので使わない。
- セッションの一覧の行をドラッグすると、同じ部署（または未配属）の中で並び替えられる（`src/components/useRowDrag.ts`。Esc でやめる）。並びは保存し、control + ] / [ で選ぶ順も同じになる。別の部署へ移すのはオフィスの Claude のドラッグで、移すと移った先の最後に並ぶ。
- 部署のメニューの「前へ移動」「次へ移動」で部署を並び替えられる。フロアの部屋を同じ順に置き直す。
- 部署のメニューの「部署を削除」で、確認のうえ部署を削除する（座っている Claude とセッションも消える）。空いた区画には次に追加する部署が入る。Claude Desktop 側のプロジェクトやセッションは消えないので、必要なら Desktop で削除する。
- 未配属の人数が多いと、通路は高くなる。どの部署も隠れないよう、フロアの枠はすべての部屋が入る高さになる。それでも画面の下に余白が出るときは、部屋の段を増やし、残りは部屋と通路を縦に伸ばして埋める（`computeWorld` の `ratio`）。
- オフィスと一覧のあいだのつまみをドラッグすると、2つの枠の高さを変えられる（上下の矢印キーでも可）。ダブルクリックで自動の高さに戻る。オフィスを低くしても、すべての部屋が小さく映って隠れない。一覧は残りの高さになり、入りきらない分は枠の中でスクロールする。高さはブラウザ・アプリごとに覚える（localStorage）。
- ピンチ（または ⌘＋ホイール）で拡大しているあいだは、マウスホイール／トラックパッドの2本指スワイプで表示位置を動かす（端まで来たらページがスクロール）。細いスクロールバーで今の位置がわかる。
- 部署名は、部署のメニューの「部署名を変更」で変えられる。

## DB スキーマとマイグレーション（Drizzle）

- テーブル定義: `server/db/schema.ts`
- マイグレーション: `drizzle/`（`drizzle-kit` が生成。適用履歴は DB の `__drizzle_migrations`）
- 接続: `server/db/client.ts`（SQLite・better-sqlite3）。まとめて書き込む処理は `server/repository.ts` の `transact` で書く（中で `await` しない）

スキーマを変えるときの流れ:

```bash
# 1. server/db/schema.ts を編集（例: sessions に列を追加）
npm run db:generate -- --name add_xxx   # 2. 差分から drizzle/000N_add_xxx.sql を生成
#    → 生成された SQL を目で確認（列名の変更などは意図どおりか）
npm run db:migrate                      # 3. 未適用のマイグレーションだけを順に適用
```

- `db:generate` と `drizzle/` はコミットする。適用済みのマイグレーションファイルは書き換えない。
- データ移行など SQL を手で書きたいときは `npx drizzle-kit generate --custom --name xxx` で空のファイルを作る。
- `npm run db:studio` でブラウザから DB の中身を見られる。DBeaver なら、接続の種類に SQLite を選んで `claude-office.db` を開く（ER図も出せる）。

## 構成

```
src/
├─ main.tsx                   起動：データを読み込み、<App> を描く
├─ app/                       画面の状態と操作（React）
│  ├─ store.ts                アプリの状態と reducer（部署・セッション・プロダクト・ダイアログ・本棚・トースト）
│  ├─ actions.ts              操作（API を呼び、成功したら dispatch・トースト）と SSE の受け取り
│  ├─ AppContext.tsx          AppProvider / useApp（状態・操作・scene を配る。SSE の購読）
│  └─ useOfficeScene.ts       ストアの変化を Phaser のフロアへ送る（部屋・着席・状態）
├─ core/
│  └─ EventBus.ts             Phaser ⇄ React 間の型付きイベント（agent:press / agent:click / agent:added / agent:removed）
├─ domain/
│  ├─ types.ts                Department / Session / Scenario / Product（費用・売上実績の LedgerRow）の型
│  ├─ rules.ts                画面・API で共通の決まり（入力チェック・上限・金額の表示）。rules.test.ts がテスト
│  ├─ taskPlan.ts            タスクの決まり（種別・ステータス・日付の計算・入力チェック）。taskPlan.test.ts がテスト
│  ├─ taskFiles.ts           参照資料の決まり（形式・上限）。taskFiles.test.ts がテスト
│  ├─ taskWork.ts            タスクと Claude のつながり（指示・返答の読み取り・ボタン・工場にいる人）。taskWork.test.ts がテスト
│  ├─ seedData.ts             部署・セッションの初期データ
│  └─ scenarios.ts            デモ用の台本（部署ごとの仕事）
├─ services/
│  ├─ dataSource.ts           データ取得口。API（/api）→ 失敗時はモック
│  └─ Director.ts             全 Claude を部署のシナリオで動かし続ける
├─ game/                      Phaser 側（キャンバス描画）
│  ├─ createGame.ts           Phaser.Game 生成
│  ├─ scenes/OfficeScene.ts   オフィス全体のシーン。addAgent / removeAgent で部屋を歩く Claude を増減
│  ├─ objects/Agent.ts        部屋や通路を歩き回る Claude
│  └─ world/
│     ├─ officeLayout.ts      部署の並び順と列の数からオフィスの大きさ・部屋位置を計算。歩ける範囲・家具の座標
│     ├─ Floor.ts             フロア：外壁・廊下を描き、部署の部屋を並べる
│     ├─ DepartmentRoom.ts    部署の部屋1つ：家具の描画、使用中の家具のハイライト・点線
│     ├─ factoryLayout.ts     タスクの工場の配置（持ち場・立ち位置）
│     ├─ FactoryFloor.ts      タスクの工場の描画（設備・ベルトコンベア・道具）
│     ├─ paint.ts             ドット描画の共通ヘルパー
│     └─ sprites.ts           Claude のドット配列
└─ components/                DOM 側（React）
   ├─ App.tsx                 画面全体（フロア・つまみ・一覧の枠・ダイアログ・本棚・メニュー・設定ページ）
   ├─ ListPanel.tsx           フロアの下の枠（「オフィス」と「タスク」のタブ）
   ├─ useSessionSwitch.ts     control + ] / [ で選んで開く（オフィスとタスクの一覧で共通）
   ├─ tasks/                  タスクのタイムライン（TaskBoard）・ドラッグ（useTaskDrag）・参照資料の欄（TaskFiles）
   ├─ settings/               設定ページ（SettingsPage）と、その中の文字の大きさ（TextSizeSettings）・ショートカットキー（ShortcutSettings）・Jira 連携（JiraSettings）
   ├─ OfficeBar.tsx           一覧の枠のいちばん下の行（稼働中の人数・部署かタスクを追加）
   ├─ SplitHandle.tsx         オフィスと一覧の高さを変えるつまみ
   ├─ Bookshelf.tsx           部署の本棚パネルの枠（位置・ドラッグ・開閉）
   ├─ ShelfBody.tsx           本棚の中身（資料の一覧・追加・編集・削除）
   ├─ FloatingMenu.tsx        Claude・部署の、押した場所に浮かぶメニュー
   ├─ floor/
   │  ├─ Area.tsx             フロアの表示枠：Phaser のキャンバス＋重ね表示、ホイール／ピンチでの移動・拡大縮小
   │  ├─ OverlayLayer.tsx     部署の看板・本棚のボタン・名札・絵文字吹き出し・トースト
   │  └─ scrollControls.ts    ホイール・トラックパッドの入力
   └─ dialogs/
      ├─ Modal.tsx            <dialog> の土台（開閉・フォーカスの戻し先）
      ├─ TaskDialog.tsx       タスクの作成・編集・削除のモーダル
      ├─ OfficeDialog.tsx     部署・Claude の名前の変更・紐づけ・削除などのモーダル（画面は office/）
      └─ ProductDialog.tsx    プロダクトの詳細・作成・編集・削除、費用・売上実績の内訳のモーダル（画面は product/）
claude/
├─ connector/                 タスクとセッションを操作する MCP サーバー（index.mjs）、権限を絞る起動役（run.sh・sandbox.sb）、Claude Desktop の拡張機能の定義（manifest.json）
└─ pack.sh                    拡張機能（.mcpb）を claude/dist に作る（npm run mcp:pack）
```

## 今後の拡張ポイント

| やりたいこと | 触る場所 |
| --- | --- |
| セッション作成で Claude を増やす | `scene.addAgent({ id, name, color, zoneId, sessionId })`。部屋（各部屋10席まで）を歩き、名札も付く |
| API から集計データを取得 | `server/routes/api_router.ts` にルート、`server/api/` に処理、`server/repository.ts` にクエリを追加 |
| 台本ではなく実イベントで動かす | `Director` の代わりに、実イベントで `agent.fx` と `DirectorView` を更新するクラスを作る |

開発時は `window.__claudeOffice.scene`（シーン）、`state`（ストアの今の状態）、`actions`（操作。`actions.toast('…')` など）を触れます。
