# claude-office

Claude の作業をドット絵の「会社」でビジュアライズするアプリ（Vite + TypeScript + Phaser 4）。

## セットアップ

clone しただけでは動かない。Postgres・`.env`・`npm install` が要る。新しい PC では手順1〜3を済ませれば画面が動き、4〜6 は使う機能に合わせて足す。

### 1. 必要なもの

| もの | 使いみち |
| --- | --- |
| Git・Node.js 22.12 以上 | API と画面（26 で動作確認） |
| Postgres | データの保存先（`localhost:5432`）。下の例は Docker を使う |
| Claude Desktop（Mac） | セッションの同期と、セッションを開くとき |
| Xcode のコマンドラインツール | Mac アプリを作るときだけ（`xcode-select --install`） |
| Claude Code の CLI | フローを自動で動かすときだけ（ログインしておく） |

Mac を前提にしている。Claude Desktop との同期と Mac アプリは、ほかの OS では使えない。

### 2. データベースを用意する

Postgres がすでに動いていれば、この手順は飛ばす。`<password>` は好きなものに変える。

```bash
docker run -d --name postgres -p 127.0.0.1:5432:5432 -e POSTGRES_PASSWORD='<password>' -v claude-company-db:/var/lib/postgresql postgres:19
```

Mac を再起動したあとなど、止まっているときは `docker start postgres` で動かす。

### 3. インストールして起動する

```bash
git clone https://github.com/kazutoichikawa/claude-office.git
cd claude-office
npm install
cp .env.example .env      # DATABASE_URL の <password> を、手順2のものに書き換える（記号は %40 のように URL 用に置き換える）
npm run db:setup          # DB claude_company を作成 → マイグレーション適用 → 初期データ投入
npm run dev               # API (8787) + 画面 (http://localhost:5173)
```

http://localhost:5173 を開き、部署の部屋が並べば完了。「DBに接続できないため、モックデータで…」と出たら、Postgres が動いているかと `.env` を確かめる。

`npm run db:setup` は最初の1回だけ。使い始めてから流すと、初期の部署の名前や並びが元に戻る。更新を取り込んだあとは、代わりに `npm run db:migrate` を使う。

### 4. Claude Code の状態を映す（フック）

`hooks/claude-code-hooks.example.json` の `hooks` の中身を `~/.claude/settings.json` の `hooks` に書き足す（すでにあるフックは残す）。以後、Claude Code で作業すると、その Claude の状態がオフィスに出る。くわしくは「Claude の状態（フック連携）」。

### 5. Mac アプリを入れる（任意）

```bash
npm run app:install       # ~/Applications/Claude Office.app を作る
open ~/Applications/Claude\ Office.app
```

Claude くんが画面の下を歩き、クリックするとオフィスが開く。サーバーはアプリが起動するので `npm run dev` は要らない（Postgres は先に動かしておく）。くわしくは「Mac アプリ」。

### 6. Jira・Obsidian（任意）

- Jira のチケットを出すには、`.env` の `JIRA_API_TOKEN` にトークンを書き、設定ページ（「オフィス」「タスク」のタブの右の「⚙ 設定」）でつなぐ。くわしくは「Jira のチケット」。
- 本棚から資料フォルダを開くには Obsidian を使う。保管庫の名前が「Obsidian Vault」でなければ、`src/domain/rules.ts` の `OBSIDIAN_VAULT` を変える。

### 7. 前の PC のデータを引き継ぐ（任意）

前の名前（claude-company）のままにしているもの：DB 名 `claude_company`、`~/Library` の保存先とログのフォルダ、画面の設定の保存キー、Mac アプリと拡張機能の ID。変えると、今あるデータや許可とのつながりが切れる。

部署・セッション・タスクなどは Postgres にあり、Git には入らない。引き継ぐときは、手順3の `npm run db:setup` の代わりに次を行う。

```bash
# 前の PC で書き出す
docker exec postgres pg_dump -U postgres -Fc claude_company > claude_company.dump
```

```bash
# 新しい PC で読み込む（claude_company がまだ無い状態で）
docker exec postgres createdb -U postgres claude_company
docker exec -i postgres pg_restore -U postgres -d claude_company < claude_company.dump
npm run db:migrate
```

- 新しい PC の Postgres は、前の PC と同じか新しい版にする（手順2の `postgres:19` を合わせる。版は `docker exec postgres postgres --version` で分かる）。
- タスクの参照資料は `~/Library/Application Support/Claude Office/task-files/` にある。フォルダごと同じ場所へ写す。
- `.env` も Git に入らないので、新しい PC で作り直す。トークンやパスワードはチャットやメールで送らない。
- この Mac の Claude Code のセッションは、その Mac の中にしか無い。引き継いでも、新しい PC からは続きを開けない。

## 開発

- DB に繋がらないときは、画面はモックデータで表示し、その旨をトースト表示します。
- `npm run build` で型チェック（フロント + サーバー）と本番ビルド。
- `npm test` で `src/**/*.test.ts` と `claude/connector/index.test.mjs` のテスト（Node の組み込みテストランナー + tsx）。
- `npm run typecheck` で型チェック（`tsconfig.json`＝画面、`server/tsconfig.json`＝サーバー・`src/domain`・`drizzle.config.ts`・`vite.config.ts`）。
- `npm run lint` で Linter（[Biome](https://biomejs.dev/)、設定は `biome.json`。推奨ルール＋React のルール、整形はしない）。エラーがあると失敗し、警告（`!` の非 null 表明など）は表示だけ。
  - 相対パスのインポート（`./`・`../`）は禁止。`@/`（＝`src/`）と `@server/`（＝`server/`）から書く。別名は `tsconfig.json` と `server/tsconfig.json` の `paths` で決める。
  - TypeScript 7（Go 版）はプログラムから呼べる API が無く ESLint の typescript-eslint が使えないため、TypeScript に頼らない Biome を使う。
  - 意図的にルールから外す行は `// biome-ignore <ルール>: <理由>` を書く（JSX の中は `{/* biome-ignore … */}`）。
- `npm run check` で Linter → 型チェック → テストをまとめて実行。

### アクセスできる範囲

この Mac の中からだけ使える。画面・Mac アプリ・Claude の拡張機能（MCP）は `localhost`、Claude Code のフックは Unix ソケットで届き、同じ Wi-Fi のほかの端末からは届かない。

- API は `127.0.0.1` と `::1` だけで待ち受ける（`server/index.ts`）。さらに、接続元か Host がこの Mac でないとき、Origin が Host と違うときは 403 で断る（`src/domain/localAccess.ts`）。ブラウザで開いたよそのサイトや、この Mac の別のポートのページからの呼び出しも、これで断る。
- API には鍵が要る（`requireKey`）。鍵はサーバーが `~/Library/Application Support/claude-company/api-key`（自分だけが読める）に作り、画面のサーバー（Vite）が中継するときに付ける。鍵なしで使えるのは、`GET /api/health`・`POST /api/tasks`（MCP のタスクの追加）・トークン付きの工程の Webhook だけ（`isOpenRoute`）。
- フックは、同じフォルダの Unix ソケット（`hooks.sock`、自分だけが開ける）だけで受ける。会話やツールの中身が入るので、ポートを先に使ったほかのプログラムに渡らないようにしている。
- 画面のサーバー（5173・5273）は、この Mac の中のどのアプリからでも使える。そこを通せば、フック以外の API は使えてしまう。
- 画面と API は、よそのサイトの枠の中に出せない（`frame-ancestors 'none'`）。
- Postgres も、手順2のように `127.0.0.1:5432:5432` で公開する。`5432:5432` と書くと、ほかの端末からも接続できる。

## 連携セッションの一覧（フロアの下の「オフィス」タブ）

Claude Desktop で開けるセッション（Claude Code と連携済み、または URL を紐づけたもの）を並べる。部署ごとに（中は席の順）、最後に未配属を並べる（いなければ出さない）。1行に1つで、上から下へ、列の終わりで次の列の上へ流す。だから、キーで選ぶと行き先はいつも「1つ下」（列の終わりでは次の列の上）になる。列の数は幅で決まる。連携済みのものには状態（待機中・処理中など）を出し、種類は左のアイコンで表す（吹き出し＝チャット、`</>`＝Code、時計＝スケジュール、2人＝Cowork。色はフロアの Claude と同じ。種類が決まっていなければ四角。`src/components/KindIcon.tsx`。タスクの種別も同じアイコンで、担当の Claude がいればその色、いなければ灰色）。

- control を押したまま `]` で下へ、`[` で上へ選ぶ（端で反対側に回る）。選んだ Claude はフロアで黄色い枠が付き、見える位置まで動く。
- control を離すと、選んでいるセッションを Claude Desktop で開く。Claude Desktop が別のデスクトップ（操作スペース）にあれば、そこへ移る。Mac アプリではオフィスが手前に残り、Claude Desktop はそのすぐ後ろ（ほかのアプリより手前）に来るので、続けて選べる（次は、いま開いたセッションの続きから）。Claude Desktop へは ⌘Tab かクリックで移る。ブラウザで使うときは Claude Desktop が手前に出る。Esc を押すか、別のアプリに移ると、開かずにやめる。
- 行をクリックしても開く。ダイアログや本棚を開いているあいだは、キーは効かない。
- Mac アプリでは、オフィスが開いていれば、ほかのアプリを使っているときも control + `]` / `[` と、タブを切り替える control + 1 / 2、タスクを追加する control + `;` が効く（押すとオフィスが手前に出る。`mac/hotkey.swift` の `ShortcutKeys`）。そのあいだ、このキーはほかのアプリには届かない（ターミナルの control + `[` ＝ Esc など）。閉じて Claude くんに戻すと、元どおり届く。ブラウザでは、オフィスの画面を使っているときだけ効く。

## タスク（フロアの下の「タスク」タブ）

Jira の Planyway のようなタイムライン。1行に1タスクで、左にタスク名・ボタン・×（削除）、右に期間の長さのバーを置く。バーと左の丸の色はステータス。部署は出さない。Jira のチケットを上、このアプリのタスクを下にまとめ、それぞれ始まりの早い順に並べる。

- バーを運ぶと日程が、端をつまむと期間が変わる。日程の無いタスク（それぞれのまとまりの下に並ぶ）は、行を押す・引くと日程が付く。運んでいるあいだに Esc を押すとやめる。
- 枠のいちばん下の「＋ タスクを追加」（「＋ 部署を追加」と同じ場所）で足す。はじめは種別が調査、ステータスが TODO、開始日と終了日が今日になっている（`newTaskDefaults`）。タスク名を押すと編集：手順・参照URL・参照資料・発生した会議・目安時間（分）・期間。
- control + 1 で「オフィス」、control + 2 で「タスク」のタブに切り替える（モーダルか本棚を開いているあいだは切り替えない）。ほかのアプリか macOS が同じキーを使っていると、そちらが優先される（設定ページに出る）。
- control + `;` で、「タスク」のタブに切り替えてタスクを追加する画面を開く（モーダルか本棚を開いているあいだは開かない）。
- ショートカットキー（オフィスを開く・閉じる、一覧で下・上を選ぶ、タブを開く、タスクを追加する）は、設定ページで変えられる。この README には、はじめのキーで書いてある。キーのボタンを押して新しいキーを押す。control・option・command のどれかが要る（F1〜F20 は、選ぶキーのほかは単独でもよい）。このブラウザ・アプリに覚えておき、Mac アプリにも渡す（決まりは `src/domain/shortcuts.ts`、保存は `src/app/shortcuts.ts`）。
- 設定ページ（`#/settings`）は、タブの右の「⚙ 設定」で開く。オフィスの上に全面で重ね、「← 戻る」で元のところへ戻る。control + 1 / 2 でも、戻ってそのタブを開く（`src/app/page.ts`・`src/components/settings/`）。
- エピックとタスクの欄の右の境目をドラッグすると、欄の幅が変わる（左右の矢印キーでも。ダブルクリックで元の幅）。幅は、このブラウザ・アプリに覚えておく（`src/app/taskColumns.ts`）。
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
- 「タスク」のタブを開くと、オフィスは工場になる（`src/game/world/factoryLayout.ts`・`FactoryFloor.ts`）。完了していないタスクの担当と Jira のチケット（下の「できること」）だけがいて、処理中のあいだは道具が速く動く。Claude を押すとタスクの編集画面が開き、いちばん上の「作業確認」（上の表のボタン）でセッションを開ける。
- 工場の Claude を別の持ち場へドラッグ＆ドロップすると、タスクのステータスが変わる。出荷口の付近で離すと完了。どちらもステータスを変えるだけで、Claude への指示は送らない（指示はボタンで送る）。Esc でやめる。
- 期日（終了日）まで残り2日以内のタスクの Claude は、汗を飛ばしながら急いで働く。過ぎると体が赤く点滅して湯気を噴き、慌てて走り回っては仕事に戻る（`dueOf`）。
- タスクのために始めた Claude（部署の無いもの）は工場だけにいて、オフィスのフロアと一覧には出ない（`taskOnlyIds`）。部署に入れると、部署にも出る。
- 完了すると、Claude は出荷口でお金を受け取り、笑顔で退場する（丸で完了を選んだときも同じ）。
- 受け持ったタスクがすべて完了した未配属の Claude は、「オフィス」のタブのフロアと一覧からもいなくなる（セッションは消さない。完了をやめると戻る）。部署の Claude は部署に残る。
- タスクを消してもセッションは残る。ただし、発行してまだ送信していないセッションは一緒に消す。担当の Claude を消しても、タスクは担当なしで残る。

### Claude の会話からタスクを作る（MCP）

Claude に「これを Claude Office のタスクにして」と頼むと、この Mac の中で動く MCP サーバー（`claude/connector/index.mjs`、ツールは `create_task` の1つ）が `POST /api/tasks` を呼んで追加する。

- Claude Desktop：`npm run mcp:pack` で作った `claude/dist/claude-office.mcpb` をダブルクリックして入れる。直したときは、作り直して入れ直す。「すべてのデータへのアクセス権」の警告は、この Mac の中で動く拡張機能すべてに出るもので、下のように絞っていても消えない。
- Claude Code（ターミナル）：このフォルダで `claude mcp add --scope user claude-office -- /bin/bash "$PWD/claude/connector/run.sh"`。
- 種別は Claude が内容から選ぶ。手順・期間・参照URL・会議・目安時間も入れられる。期間を言わなければ日程なし。
- TODO・担当なしで入り、開いている画面にもすぐ出る（SSE の `task-changed`）。作業は始まらない。
- アプリ（API）が動いている Mac だけで使える。接続先を変えるときは、環境変数 `CLAUDE_OFFICE_PORT`（既定は 8787）。つなげるのは、この Mac の中だけ。
- 権限は、macOS のサンドボックスで必要な分に絞る（`run.sh` → `sandbox.sb`。書いていないことはすべて禁止）。できるのは、Node.js と自分のコードを読むことと、API のポートへの通信だけ。利用者のファイルの読み書き・ほかのプログラムの起動・インターネットへの通信はできず、環境変数も渡さない。絞れているかは `index.test.mjs` で確かめている。`index.mjs` を直接 `node` で動かすと、絞られない。
- 一覧の取得・編集・削除、Jira への直接作成、参照資料の添付はできない。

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
2. `.env` に `JIRA_API_TOKEN=` として書く（毎回読むので、サーバーの再起動は要らない）。DB・画面・ログには出さない。
3. 設定ページ（タブの右の「⚙ 設定」）の「Jira 連携」で、サイトの URL・スペースのキー・メールアドレスを入れて「接続を確認」→「保存する」。サイトの ID・自分の識別子は Jira から調べる。2つめからは「＋ スペースを追加」。トークンは1つなので、どのスペースも同じ Atlassian アカウントで開けるものにする。同じキーのスペースは、サイトが違っても2つは入れられない（チケットをキーで見分けるため）。
4. 設定したあとは、同じところの一覧の「設定」で、スペースごとに Jira との対応を変えられる（はじめてのときは「接続を確認」のあと。接続先は「接続先」を押すと出る。`validateMapping`。サイトやスペースが違っても、ここで合わせる）。
   - ステータスと持ち場：Jira のステータスごとに、TODO・進行中・レビュー中を選ぶ。はじめは Jira の分類（未着手・進行中）で決まり、変えたものだけを `ticket_connections.status_map` に残す（`stageOf`）。Jira で「完了」に分類されるものは変えられない。
   - 開始日に使う項目：サイトにある日付の項目から選ぶ。はじめは「Start date」か「開始日」。使わなければ、期限だけの1日のバーになる。
   - タスクを Jira に移すときのチケットの種類。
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
- 階層は、立つところと姿でわかる：エピック＝王冠、タスク＝ふつうの大きさ、サブタスク＝体と道具が小さい。工場の床は、エピックごとの班の帯に分け、あいだを手前と同じベルトコンベアで区切る（`laneShapes`・`crewSpots`。並びは一覧と同じ）。持ち場が横に並ぶときは横の帯、縦に積まれるときは縦の帯になる。エピックの無いチケットとこのアプリのタスクは、最後の班に入る（看板は出さない）。エピックは複数のタスクのまとめなので、持ち場には立たず、自分の班の端の監督室（持ち場が縦に積まれるときは、いちばん上）の指揮台で、指示棒・メガホン・チェック表を持ち替えながら指揮する（ステータスと期日は一覧で見る。エピックがいなければ、監督室も出さない）。サブタスクは親のタスクのすぐ手前に並べ、線で結ぶ。親と違うステータスなら、同じ帯の中の自分の持ち場にいて、点線でつなぐ（`src/domain/ticketFamily.ts`）。親が自分の担当でない（または完了した）ときは、灰色の Claude で出す。押すと Jira で開き、動かすことはできない。
- 一覧では、Planyway のサブグループのように、エピックを左の欄に出し、その中にタスクとサブタスクを字下げして並べる（`boardRows`・`boardGroups`）。左の帯の色は、工場の線と同じ。エピックの期間は、いちばん上の細い行で変える。エピックの欄には、期日と、下にあるタスク・サブタスクのうち完了した数を出す。自分の担当でないものや完了したものも、件数のためだけに Jira から取得して数える（`fetchEpics`・`epicProgress`。内訳は、件数にカーソルを乗せると出る）。エピックの無いチケットは「エピックなし」、Jira 以外は「このアプリのタスク」として下にまとめる。チケットが1つも無ければ、左の欄は出さない。日程の無い親は、子のいちばん早い開始日で並べる。親のタスクが自分の担当でないサブタスクは、その上のエピックまではたどらない。
- 件名・期限（スペースに項目があれば開始日も）を変える。バーを運んでもよい。期限だけのチケットは1日のバー、期限の無いチケットは日程なしになる。Jira の編集画面に開始日の項目が無いスペースでは、期限だけを変えて知らせる（`editWithoutStart`）。
- 一覧の上の「Jira」の札で、Jira のステータス（BACKLOG・To Do など）ごとに表示・非表示を切り替えられる（`ticketStatuses`・`shownTasks`）。このアプリのタスクは、いつも出す。エピックは、中に出すものがあれば見出しとして残す。隠したチケットの Claude は、工場からも外れる（`useFactoryTasks`。隠した親との線も消える）。
- 丸を押すと、いま選べる Jira のステータスが出る（解決状況などの入力が要るものは、Jira で変える）。工場で Claude を動かしたときも、ここで選ぶ。工場の持ち場は、設定の「ステータスと持ち場」で決まる（はじめは、Jira の「進行中」に分類されるものは、名前がレビュー中でも進行中に置く）。
- 「作業開始」で、説明文を Jira から取って指示に入れ、種別に合うセッションを1つ発行して紐づけ、Jira を進行中にする。行き先が1つに決まらないときは、画面で選ぶ。そのあとのステータスは自動では動かさない。「手順を作成」は無い（手順の保存先が無いため）。エピックには「作業開始」も出さない（始まったセッションがあれば「作業確認」は出る）。
- 削除は、確認のうえ Jira からも消す（元に戻せない）。サブタスクのあるチケットは消せない。
- タスクの編集画面の「Jira に移す…」で、タスクを自分が担当のチケットにする（スペースがいくつもあれば、移す先を選ぶ）。手順・参照URL・会議・目安時間・期間は説明文に入り、参照資料はチケットに添付する。すべて添付できたらタスクと、この Mac の資料の写しを消し、種別と担当の Claude を紐付けに引き継ぐ。途中で失敗したら、作りかけのチケットを消して、タスクを残す。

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

- 未読かどうかは Claude Desktop の記録（チャットの見た時刻、Cowork・クラウドの Code の未読フラグ、この Mac の Code を表示した時刻）から、3秒ごとに決める。Desktop で直接読んでも消える。スケジュールのタスクは、未読かどうかに関わらず、最後に始まった回（実行中も含む）を開く。Claude Desktop の一覧に回が無ければ、スケジュールの画面を開く（`src/domain/latestRun.ts`）。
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
- 対応が要るセッション（🙋 承認待ち・❓ 回答待ち・❗ 未紐づけ）と未読の返答（「....」）は、1つずつ吹き出しになって Claude くんのまわりを囲む。吹き出しを押すとそのセッション、体を押すとオフィスが開く。14 を超えた分は「+3」のようにまとめる。
- 開いたオフィスは常に手前に出る。「表示 > 常に手前に表示」（⌘T）で切り替える。⌘R で読み込み直す。
- 画面（アプリ専用のポート 5273）と API（8787）のサーバーが止まっていれば、アプリが起動する。アプリを終了すると、アプリが起動した分だけ止まる。Postgres は先に動かしておく。
- `main.swift`＝ウインドウ・サーバー・メニュー、`pet.swift`＝歩く Claude くん（開くときに飛び上がり、閉じるときに降りてくる動きも）、`sprite.swift`＝Claude くんのドット絵（アイコンにも使う）、`hotkey.swift`＝ショートカット、`behind.swift`＝オフィスを手前に残したままセッションを開く。
- サーバーのログは `~/Library/Logs/claude-company/server.log`。
- 画面のコードの変更はそのまま反映される。作り直しが要るのは、`mac/` を変えたときと、プロジェクトのフォルダを移したとき。

## API（`server/`、Koa + pg）

- `server/index.ts` … Koa アプリ（ログ・エラー処理・アクセスの確認・JSON ボディ・ルーター）。フックは `server/lib/hookServer.ts` が別に受ける
- `server/router.ts` … 親ルーター（`/api`）。下の2つを統合する
  - `server/routes/api_router.ts` … 画面向けの API（実装は `server/api/**`、1ファイル1関数）
  - `server/routes/webhook_router.ts` … フローの工程の Webhook と、Claude Code のフック（実装は `server/webhooks/**`）
- `server/lib/` … 共有部品（SSE の配信ハブ、フックのログ、レスポンスの補助）

| メソッド | パス | 内容 |
| --- | --- | --- |
| GET | `/api/health` | DB 接続確認 |
| GET / POST | `/api/tickets`・`/api/tickets/sync` | 取得済みの Jira のチケットと取得の様子 / いますぐ取得する |
| PATCH / DELETE | `/api/tickets/:id` | 件名・日程・種別を変える / Jira から消す |
| GET / POST | `/api/tickets/:id/transitions` | 選べるステータス / ステータスを変える `{ moveId }` |
| PUT | `/api/tickets/:id/claude-session` | 担当に、すでにあるセッションを紐づける `{ url }`（`/api/tasks/:id/claude-session` と同じ。Jira は変えない） |
| GET / POST | `/api/tickets/:id/prompt`・`/api/tickets/:id/start` | 貼り付ける指示 / Claude に頼む |
| POST | `/api/tasks/:id/move-to-ticket` | タスクを Jira に移す `{ connectionId }`（スペースが1つなら省ける） |
| GET / POST | `/api/ticket-connections` | Jira のスペースの接続設定の一覧 / 追加 |
| PUT / DELETE | `/api/ticket-connections/:id` | 接続設定を変える / 連携を外す |
| POST | `/api/ticket-connections/test` | 保存せずに確かめる |
| GET | `/api/departments` | 部署一覧（紐づく Claude プロジェクトの URL `claudeProjectUrl` 付き） |
| PUT | `/api/departments/:id/claude-project` | Claude（chat/cowork）のプロジェクトを紐づけ `{ url }`（`https://claude.ai/` で始まる URL）。`{ url: null }` で解除。別の部署に紐づいていれば 409 |
| POST | `/api/departments` | 部署の作成 `{ name }`。並び順（空いている最初の場所）・色・台本はサーバーが自動で決める |
| DELETE | `/api/departments/:id` | 部署の削除。その部署のセッションも消える（Claude Desktop 側は消えない） |
| GET | `/api/departments/:id/flow` | 部署のフロー `{ steps, edges, eligible, webhooks }`（フローに入れられるセッション・各工程の Webhook の URL） |
| PUT | `/api/departments/:id/flow` | フローを保存 `{ steps: [{ sessionId, skill, args }], edges: [{ from, to }] }`。フローに入れられないセッション・輪になるつなぎ方は 400。同じセッションの工程は Webhook の URL を引き継ぐ |
| POST | `/api/departments/:id/flow/run` | フローを実行（入ってくる矢印の無い工程をすべて始める） |
| GET | `/api/departments/:id/flow/runs` | 工程の実行記録（新しい順） |
| POST | `/api/flow/hook/:token` | 工程の Webhook。本文（text または `{ result }`）を結果としてその工程を完了にし、次の工程へ進む |
| GET | `/api/departments/:id/skills` | フローで選べるスキルの候補 |
| PUT | `/api/departments/order` | 部署の並び替え `{ ids }`（今ある部署の ID をすべて、新しい順に）。部署一覧を返す |
| PATCH | `/api/departments/:id` | 部署名の変更 `{ name }`（前後の空白を除いて1〜20文字） |
| GET | `/api/sessions` | セッション一覧 |
| POST | `/api/sessions` | セッション（Claude）作成 `{ title, departmentId, kind?, status?, url? }`。title は Claude の名前（1〜20文字）、色はランダム。kind は `code` / `chat` / `cowork`。種類があれば紐づけの目印 `linkToken` を返す。部署が満席=10件なら 409 |
| PATCH | `/api/sessions/:id` | Claude の名前の変更 `{ title }`（1〜20文字） |
| PUT | `/api/sessions/:id/claude-session` | Claude（chat/cowork）のセッションを紐づけ `{ url }`（`https://claude.ai/` で始まる URL）。`{ url: null }` で解除。別の Claude に紐づいていれば 409 |
| DELETE | `/api/sessions/:id` | セッション削除 |
| POST | `/api/hooks` | Claude Code のフックの受け口（フックの JSON をそのまま送る。Unix ソケット `hooks.sock` だけで、ポートでは受けない）。状態を更新して画面に通知 |
| POST | `/api/sessions/sync` | Claude Desktop の一覧と見比べて、いないセッションを未配属として足す。`{ added, listRead }` を返す。`{ opened: true }`（オフィスを開いたとき）なら、Desktop で消えたセッションも外す |
| GET | `/api/attention` | Claude くんのまわりに出す吹き出し `{ items }`。利用者の対応を待っているセッション（急ぐ順）と、未読の返答があるセッション（新しい順） |
| POST | `/api/sessions/:id/read` | このアプリから開いたセッションを、読んだことにする |
| PUT | `/api/sessions/:id/department` | セッションを部署に入れる・別の部署へ移す `{ departmentId }`。`null` なら部署から外して未配属にする（まだ始まっていなくて、タスクも無ければ 409）。満席・すでにその部署にいる・フローでつながっている・フローの実行中なら 409 |
| GET | `/api/events` | 画面が受け取る状態変化の通知（Server-Sent Events） |
| GET | `/api/scenarios` | 台本 |
| GET | `/api/tasks` | タスク一覧（作った順） |
| POST | `/api/tasks` | タスクの作成 `{ title, kind, status?, startDate?, endDate?, refUrl?, meeting?, minutes?, steps?, sessionId? }`。日付は `YYYY-MM-DD` で、開始日と終了日をそろえて送る（日程なしなら両方 null） |
| PATCH | `/api/tasks/:id` | タスクの編集（送った項目だけ更新） |
| DELETE | `/api/tasks/:id` | タスクの削除（参照資料も消える） |
| POST | `/api/tasks/:id/files?name=…` | 参照資料を1つ足す。本文はファイルそのもの（`application/octet-stream`）。大きすぎれば 413、10個を超えれば 409 |
| GET | `/api/tasks/:id/files/:fileId` | 参照資料を開く |
| DELETE | `/api/tasks/:id/files/:fileId` | 参照資料を消す |
| POST | `/api/tasks/:id/start` | 担当の Claude に頼む`{ job? }`（steps=手順の具体化。TODO か、セッションが紐づいていないタスク。TODO に戻る / work=作業。省略すると、TODO で手順がまだなら steps）。担当がいなければ、種別に合うセッションを発行する。開くリンク `openUrl` を返す。完了なら 409 |
| PUT | `/api/tasks/:id/claude-session` | 担当に、すでにあるセッションを紐づける `{ url }`（`https://claude.ai/` で始まる URL）。担当がいなければ作り、種別を URL の種類に合わせる。完了している・もう紐づいている・URL が別の Claude のものなら 409 |
| GET | `/api/products` | プロダクト一覧（部署 ID `departmentId`、目標売上 `targetRevenue`、`url`、資料フォルダ `docPath`（Obsidian の保管庫「Obsidian Vault」の中のパス）、費用 `costs[]`・売上実績 `sales[]`（各 `{ id, item, amount }`、追加順）付き） |
| POST | `/api/products` | プロダクトの作成 `{ departmentId, name, description?, targetRevenue?, url?, docPath? }`。名前は1〜40文字、詳細は5000文字以内、目標売上は0以上の整数、URL は http(s)、docPath は300文字以内（前後の / を除く。`..` は不可）。部署の中で最後に並ぶ。部署内で同名なら 409 |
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
- 部署のモーダルの Claude の一覧にも状態を表示する（未連携は「セッション未紐づけ」または「Claude Code 未連携」）。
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
| セッション未紐づけ | ❗（赤） | Claude のメニュー（紐づけ）を開く |

Mac アプリでオフィスを閉じているあいだは、画面の下を歩く Claude くんのまわりに、対応待ちのセッションの数だけ同じ印の吹き出しを出す（3秒ごとに確かめる）。

吹き出しと中の印はドット絵で描く（オフィスは `src/components/floor/pixelMarks.ts`、Claude くんは `mac/sprite.swift` の `Glyph`。❗ の高さのほかは、両方を同じ絵にそろえる）。

吹き出しが無いときにセッションを開くには、Claude を押して「作業を確認する」か、右の連携セッションの一覧から選ぶ。

Desktop の Code セッション ID（`local_…`）は、フックの送信先 URL の `?host_session=${CLAUDE_CODE_HOST_SESSION_ID}` で届き、`sessions.claude_desktop_session_id` に保存する。

## セッションを増やす（Claude Desktop で始める）

部署のモーダルの「＋ セッションを追加」で、Claude の名前と種類（Code / チャット / Cowork）を選ぶ。
Claude Desktop に新しいセッションを開き、最初のメッセージを入力欄に入れる（送信は利用者が押す）。

| 種類 | 開くリンク | 紐づけ（DB の `url`） |
| --- | --- | --- |
| Code | `claude://code/new?q=…` | 最初のメッセージの末尾に目印 `[claude-office:<token>]` を入れる。送信されると UserPromptSubmit のフックの `prompt` に目印が載るので、そのセッションに自動で紐づけ、`url` に `claude://code/continue?session=local_…`（Desktop の ID が無ければ `claude://resume?session=<session_id>`）を書き込む。連携（`claude_code_session_id` など）と状態も同時に設定し、画面には `session-linked` で通知する |
| チャット | `claude://claude.ai/new?q=…&surface=chat` | 送信されたら、Desktop の一覧から始まった会話を見つけて `url` に書き込む（下の「チャット・Cowork の紐づけ」）。だめなときの URL の貼り付け欄もある |
| Cowork | `claude://cowork/new?q=…` | チャットと同じ |

- 作業フォルダは指定しない（Desktop 側で選ぶ）。
- チャットを部署のプロジェクトの中で始めることはできない（Desktop のリンクにプロジェクトを指定する引数が無い）。
- 目印は紐づいたら消える（`sessions.link_token`）。待つ画面を閉じても、Claude のメニューの「URL を登録」から後で貼れる。

### チャット・Cowork の紐づけ

チャットと Cowork にはフックが無いので、始まった会話を Claude Desktop の一覧から見つけて紐づける（`server/lib/autoLink.ts`）。準備は要らず、最初のメッセージに目印も入れない。

- ボタンで Desktop を開いたあと30分のあいだ、同じ種類で増えた会話を選ぶ（`openedItem`）。そのあいだに同じ種類の会話を別の用事で始めると、そちらを選ぶことがある。
- 1つに決められないときは紐づけない（URL を貼る）。
- 待っている途中でサーバーを再起動すると、待つのをやめる。

## フロー（部署内のセッションをつないでスキルを順に実行）

部署のモーダルの「⛓ フロー」で、部署のセッションごとに「実行するスキル」「追加の指示」「終わったら次に動くセッション」を決める。
フロアには、つながりをClaude の足元に点線の矢印で描く（実行中は黄色）。

フローに入れられるのは、Claude Code と紐づき、一度フックが届いた（作業フォルダが分かる）セッションだけ。サーバーが `claude -p --resume <session_id> --output-format stream-json "/スキル …"` を、そのセッションの作業フォルダ（`sessions.claude_code_cwd`）で裏実行し、終わったら次へ進む。

- **始まり方**：ダイアログの「保存して実行」（入ってくる矢印の無い工程から）、工程の Webhook が叩かれたとき、Code のセッションが Desktop で手でそのスキルを使い終えたとき
  （フックの PreToolUse の Skill ツール、または `/スキル名` で始まるプロンプトのあとの Stop で検知）。
- **Webhook**：工程ごとに `http://localhost:8787/api/flow/hook/<token>` を発行する（ダイアログの「この工程の Webhook」でコピー）。本文（text、または JSON の `{ result }`）を結果として、その工程を完了にして次へ進む。
- **工程の承認**：そのセッションで許可済みの操作だけ行う（承認が要る操作は断って続ける。断った数は記録に残る）。実行がエラーで終わったら、そこでフローを止めてトーストで知らせる。
- **受け渡し**：前の工程の最後の返答（Webhook が叩かれたときは、その本文）を「前の工程の結果：…」として次のプロンプトに添える。
- **結果のファイル**：工程ごとに `outputs/<部署名>/<セッション名>_<YYYYMMDD-HHmmss>/` に `prompt.md`・`result.md`・`run.json`（記録・断った操作）・`log.jsonl`（自動の工程の出力）を残す（`outputs/` は Git の対象外）。
- 合流（矢印が2本入る）は、どちらかの前の工程が終わるたびに実行する。自動の工程は 30 分で打ち切る。同じセッションに自動の工程が重なったら順番待ち。
  サーバーを再起動すると、実行中の工程は失敗になる。
- 裏実行に使う CLI は `CLAUDE_BIN` → PATH 上の `claude` → `~/.local/bin/claude` の順に探す。**CLI は Desktop とは別にログインが必要**（ターミナルで `claude` を起動して `/login`。`claude auth status` の `loggedIn` が true になっていること）。未ログインだと工程は「Not logged in」で失敗する。

## セッションの種類による見た目

| 種類 | 判定 | 見た目 |
| --- | --- | --- |
| Claude Code | `url` が `https://claude.ai/code/…`・`claude://code/…`・`claude://resume…`、またはフックのイベントを受け取ったことがある（`last_hook_at` あり） | サングラス＋ヘッドホン |
| Claude（チャット） | `url` が上記以外の claude.ai の URL（`/chat/…` など） | 装飾なし |
| Cowork | `url` が `https://claude.ai/cowork/…` | 作業着（紺に黄色の反射ライン） |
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
      doc_path: 資料フォルダ（Obsidian の保管庫の中のパス。NULL なら未設定）
      icon（既定 📦） / sort_order
   │ 1
   │      product_costs.product_id / product_sales.product_id  NOT NULL / ON DELETE CASCADE
   │ *
product_costs（費用）・product_sales（売上実績）
      item: 費用項目 / 売上項目（1〜40文字） / amount: 金額（円、0以上）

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
ticket_connections（Jira の接続設定。1スペースに1行。API トークンは .env）
      site_url / cloud_id / space_id / space_key（UNIQUE） / account_email / account_id / issue_type_id / start_date_field_id（NULL 可）
```

- 部署を削除すると、その部署のセッションとプロダクトも消える。
- プロダクトは、その部署のモーダルの中（Claude の一覧の上）に表示する。
  - 「＋ プロダクトを追加」で作成、プロダクトを押すと詳細（詳細・URL・目標売上・費用合計・売上合計、編集・削除）。
  - 費用合計・売上合計を押すと内訳。行は1行ずつ追加・編集・削除し、操作のたびに保存する。
  - DB に繋がらない（モック表示の）ときは保存できない。
- 部屋の本棚を押すと、その部署の本棚（プロダクトの資料フォルダの一覧）が浮かんで開く。プロダクト名を押すと `obsidian://open?vault=Obsidian%20Vault&file=<資料フォルダ>` で Obsidian のそのフォルダを開く。×・Esc・本棚の外を押すと閉じる。プロダクトの詳細の「📂 資料を見る」でも同じ。
- フロアの部屋の看板（部署名）を押すと、部署のモーダルが開く。以下の部署の操作はここで行う。ここから開いた画面は上に重なり、閉じるとモーダルに戻る。
- 部署のモーダルの「Claude のプロジェクトを開く」を押すと、紐づいた Claude（chat/cowork）のプロジェクトを Claude Desktop で開く（`https://claude.ai/<パス>` を `claude://claude.ai/<パス>` にして開く）。
  - 未紐づけ（ボタンは「Claude のプロジェクトを紐づける」）なら Claude Desktop のプロジェクト一覧（`claude://claude.ai/projects`）を開き、アプリに URL の入力欄を出す。「新規プロジェクト」で作ったプロジェクトの URL を貼ると `departments.claude_project_url` に保存し、そのプロジェクトを開く。
  - プロジェクトの自動作成はしない（claude.ai のプロジェクト作成には公開 API がなく、ログイン情報が必要なため）。
- 追加した Claude の体の色はランダム。Claude のメニュー → 「名前を変更」で名前を変えられる。
- Claude のメニュー → 「セッションを削除」で、確認のうえセッションを削除する（Claude も消える）。
  - Claude Desktop 側（chat / Cowork）のセッションは自動では削除できない（削除用のリンクがなく、claude.ai の削除にはログイン情報が必要なため）。紐づいていれば削除後に Claude Desktop でそのセッションを開くので、そこで手動で削除する。
- 逆に、Claude Desktop で消したセッションは、次にオフィスを開いたときに外れる（画面が見えるようになってから数秒。`server/lib/desktopRemoved.ts`）。
  - Desktop の一覧に載っているのを一度見たものが、同じ一覧からいなくなり、5秒後に読み直してもいなければ外す。一覧が空・読めない・別のアカウントのときは何もしない。見たものは `~/Library/Application Support/claude-company/seen.json` に覚える（`DESKTOP_SEEN_FILE` で変えられる）。
  - チャット・Cowork は Desktop の画面キャッシュから見るので、Desktop がそれを書き換えるまで遅れる。チャットはアーカイブしたときも外れる（削除と見分けられない）。Code はアーカイブしても残る。
  - クラウドの Code は、終わっただけでも一覧から消えるので対象にしない。
- Claude（部屋のアバター、または部署のモーダルの Claude の一覧）を押すとメニュー → 「作業を確認する」で、その Claude に紐づいた chat/cowork のセッションを Claude Desktop で開く。
  - 未紐づけなら部署のプロジェクトを Claude Desktop で開き、アプリに URL の入力欄を出す。そこで始めたチャット（Cowork ならタスク）の URL を貼ると `sessions.url` に保存して開く。
  - 部署のプロジェクトも未紐づけなら、先にプロジェクトの紐づけ（上と同じ）をしてから、続けてセッションの紐づけに進む。
- 未紐づけの Claude のメニュー → 「URL を登録」で、すでにあるセッションの URL（`https://claude.ai/…`）を貼って紐づける。部署のプロジェクトは要らず、未配属の Claude でも使える。この Mac の Code のセッションには claude.ai の URL が無いので、最初のメッセージの目印で紐づける。
- 部署のモーダルの「＋ セッションを追加」で、部署の部屋に Claude が増える（1部署10席まで。満席ならボタンが押せなくなる）。
- 一覧の枠のいちばん下の「＋ 部署を追加」（「オフィス」のタブのときだけ出る）で部署（部屋）を増やせる。部屋は並び順に左上から右へ並ぶ。部屋の幅は人数で決まり（3人ごとに1カラム）、段の余りは混んでいる部屋を広げて埋める。カラムの数は、フロアの枠の幅に入る範囲で、余りが少なくなるように決まる（`src/domain/floorPlan.ts`）。連携セッションの一覧の枠も、同じ決め方で並べる。
- Claude をドラッグして別の部署の部屋で離すと、その部署へ移る。部屋の外の通路で離すと、部署から外れて未配属になる（タスクを受け持っていれば「タスク」のタブの工場だけに出る。セッションは消えない）。まだセッションが始まっていない Claude は、タスクを受け持っていなければ外せない。
- Claude にカーソルを乗せると、歩くのや仕事をやめ、こちらを向いて笑顔になる（「タスク」のタブの工場でも同じ）。カーソルを外すと、続きから動く。
- ドラッグして離した Claude は、その場所にぽんっと現れる（家具や壁の上なら、いちばん近い歩けるところ）。Esc でやめたときや移せなかったときは、元の場所へ走って戻る。
- ドラッグ以外で部署に入った Claude は、部屋の入口（手前の中央）から歩いて入ってくる（画面を開いたときに、もういる Claude は除く）。
- フローの矢印でつながっている・フローの実行中の Claude は、移すことも外すこともできない（矢印は部署の中だけのものなので、先に外す）。
- 部屋には、部署ごとに違うラグと家具（ソファ・水そう・自販機など）が置かれる。部署の ID から決めるので、作成時にランダムに決まり、そのあとは変わらない（`src/domain/roomDecor.ts`、絵は `src/game/world/furniture.ts`）。
- 手の空いている Claude は、ときどき2人で近寄って話す（部屋ごとと、通路で1組まで。`src/game/scenes/Chats.ts`）。仕事や承認待ちが入ればすぐやめる。吹き出しは対応が要るときだけのものなので使わない。
- 部署のモーダルの「← 前へ」「次へ →」で部署を並び替えられる。フロアの部屋を同じ順に置き直す。
- 部署のモーダルの「部署を削除」で、確認のうえ部署を削除する（座っている Claude とセッションも消える）。空いた区画には次に追加する部署が入る。Claude Desktop 側のプロジェクトやセッションは消えないので、必要なら Desktop で削除する。
- 未配属の人数が多いと、通路は高くなる。どの部署も隠れないよう、フロアの枠はすべての部屋が入る高さになる。それでも画面の下に余白が出るときは、部屋の段を増やし、残りは部屋と通路を縦に伸ばして埋める（`computeWorld` の `ratio`）。
- オフィスと一覧のあいだのつまみをドラッグすると、2つの枠の高さを変えられる（上下の矢印キーでも可）。ダブルクリックで自動の高さに戻る。オフィスを低くしても、すべての部屋が小さく映って隠れない。一覧は残りの高さになり、入りきらない分は枠の中でスクロールする。高さはブラウザ・アプリごとに覚える（localStorage）。
- ピンチ（または ⌘＋ホイール）で拡大しているあいだは、マウスホイール／トラックパッドの2本指スワイプで表示位置を動かす（端まで来たらページがスクロール）。細いスクロールバーで今の位置がわかる。
- 部署名は部署のモーダルの ✎ から変更できる（Enter で保存、Esc で取り消し、外をクリックで保存）。

## DB スキーマとマイグレーション（Drizzle）

- テーブル定義: `server/db/schema.ts`
- マイグレーション: `drizzle/`（`drizzle-kit` が生成。適用履歴は DB の `drizzle.__drizzle_migrations`）

スキーマを変えるときの流れ:

```bash
# 1. server/db/schema.ts を編集（例: sessions に列を追加）
npm run db:generate -- --name add_xxx   # 2. 差分から drizzle/000N_add_xxx.sql を生成
#    → 生成された SQL を目で確認（列名の変更などは意図どおりか）
npm run db:migrate                      # 3. 未適用のマイグレーションだけを順に適用
```

- `db:generate` と `drizzle/` はコミットする。適用済みのマイグレーションファイルは書き換えない。
- データ移行など SQL を手で書きたいときは `npx drizzle-kit generate --custom --name xxx` で空のファイルを作る。
- `npm run db:studio` でブラウザから DB の中身を見られる。

## 構成

```
src/
├─ main.tsx                   起動：データを読み込み、<App> を描く
├─ app/                       画面の状態と操作（React）
│  ├─ store.ts                アプリの状態と reducer（部署・セッション・プロダクト・ダイアログ・本棚・トースト）
│  ├─ actions.ts              操作（API を呼び、成功したら dispatch・トースト）と SSE の受け取り
│  ├─ AppContext.tsx          AppProvider / useApp（状態・操作・scene を配る。SSE の購読）
│  └─ useOfficeScene.ts       ストアの変化を Phaser のフロアへ送る（部屋・着席・状態・フローの矢印）
├─ core/
│  └─ EventBus.ts             Phaser ⇄ React 間の型付きイベント（agent:click / agent:added / agent:removed）
├─ domain/
│  ├─ types.ts                Department / Session / Scenario / Product（費用・売上実績の LedgerRow）の型
│  ├─ flow.ts                 フローの決まり（輪の検出・工程の動かし方・プロンプト・出力フォルダ名）。flow.test.ts がテスト
│  ├─ rules.ts                画面・API で共通の決まり（入力チェック・上限・金額の表示）。rules.test.ts がテスト
│  ├─ taskPlan.ts            タスクの決まり（種別・ステータス・日付の計算・入力チェック）。taskPlan.test.ts がテスト
│  ├─ taskFiles.ts           参照資料の決まり（形式・上限）。taskFiles.test.ts がテスト
│  ├─ taskWork.ts            タスクと Claude のつながり（指示・返答の読み取り・ボタン・工場にいる人）。taskWork.test.ts がテスト
│  ├─ seedData.ts             部署・セッション・プロダクトの初期データ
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
   ├─ App.tsx                 画面全体（フロア・下の行・連携セッションの一覧・ダイアログ・本棚）
   ├─ ListPanel.tsx           フロアの下の枠（「オフィス」と「タスク」のタブ）
   ├─ useSessionSwitch.ts     control + ] / [ で選んで開く（オフィスとタスクの一覧で共通）
   ├─ tasks/                  タスクのタイムライン（TaskBoard）・ドラッグ（useTaskDrag）・参照資料の欄（TaskFiles）
   ├─ settings/               設定ページ（SettingsPage）と、その中のショートカットキー（ShortcutSettings）・Jira 連携（JiraSettings）
   ├─ OfficeBar.tsx           一覧の枠のいちばん下の行（稼働中の人数・部署かタスクを追加）
   ├─ SplitHandle.tsx         オフィスと一覧の高さを変えるつまみ
   ├─ Bookshelf.tsx           部署の本棚パネル（プロダクトの資料フォルダを Obsidian で開く）
   ├─ floor/
   │  ├─ Area.tsx             フロアの表示枠：Phaser のキャンバス＋重ね表示、ホイール／ピンチでの移動・拡大縮小
   │  ├─ OverlayLayer.tsx     部署の看板・本棚のボタン・名札・絵文字吹き出し・トースト
   │  └─ scrollControls.ts    ホイール・トラックパッドの入力
   └─ dialogs/
      ├─ Modal.tsx            <dialog> の土台（開閉・フォーカスの戻し先）
      ├─ DepartmentDialog.tsx 部署のモーダル（部署名・プロダクト・Claude の一覧・並び順・削除）
      ├─ TaskDialog.tsx       タスクの作成・編集・削除のモーダル
      ├─ ProductCard.tsx      プロダクト1件（部署のモーダルの中に並ぶ。押すと詳細）
      ├─ OfficeDialog.tsx     部署・Claude のメニューのモーダル（画面は office/）
      ├─ ProductDialog.tsx    プロダクトの詳細・作成・編集・削除、費用・売上実績の内訳のモーダル（画面は product/）
      └─ FlowDialog.tsx       部署のフローの編集（スキル・つながり・Webhook）と実行の記録のモーダル
claude/
├─ connector/                 タスクを作る MCP サーバー（index.mjs）、権限を絞る起動役（run.sh・sandbox.sb）、Claude Desktop の拡張機能の定義（manifest.json）
└─ pack.sh                    拡張機能（.mcpb）を claude/dist に作る（npm run mcp:pack）
```

## 今後の拡張ポイント

| やりたいこと | 触る場所 |
| --- | --- |
| 部署（部屋）を増やす | `departments` テーブルに行を追加（`grid_col` / `grid_row` が並び順。列→段の順に数える）。オフィスの大きさは自動計算 |
| セッション作成で Claude を増やす | `scene.addAgent({ id, name, zoneId, sessionId })`。部屋（各部屋10席まで）を歩き、名札・カード件数も自動更新 |
| クリックでセッションへジャンプ | `Session.url` を入れると、吹き出しを押したとき（`OverlayLayer.tsx`）に Claude Desktop で開く |
| API から集計データを取得 | `server/index.ts` にルート、`server/repository.ts` にクエリを追加 |
| 台本ではなく実イベントで動かす | `Director` の代わりに、実イベントで `agent.fx` と `DirectorView` を更新するクラスを作る |

開発時は `window.__claudeOffice.scene`（シーン）、`state`（ストアの今の状態）、`actions`（操作。`actions.toast('…')` など）を触れます。
