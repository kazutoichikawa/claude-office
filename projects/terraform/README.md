# GCP へのデプロイ

API（Koa）とビルドした画面を 1 つのコンテナにして Cloud Run で動かし、DB は Cloud SQL for PostgreSQL を使う。
インフラは Terraform（`projects/terraform/`）、アプリの更新は GitHub Actions（`.github/workflows/deploy.yml`）か手元のスクリプト（`projects/terraform/scripts/deploy.sh`）。

```
ブラウザ / スマホ / Mac の Claude Code のフック
        │ HTTPS（Basic 認証。承認ページ・工程の Webhook・/api/health は推測できないトークンで守るので認証なし）
        ▼
Cloud Run「claude-company」（1 台まで・使わないときは 0 台）
  └ Dockerfile のイメージ：node --import tsx server/index.ts ＋ dist/ の画面
        │ Unix ソケット /cloudsql/…（Cloud SQL の接続。IAM で認証）
        ▼
Cloud SQL「claude-company-db」（PostgreSQL 17、db-f1-micro、毎日バックアップ）

Cloud Run ジョブ「claude-company-migrate」… 同じイメージで server/migrate.ts（初期データは server/seed.ts）
Artifact Registry「claude-company」… イメージ置き場（新しい 10 個を残し、30 日より古いものは消す）
Secret Manager … DATABASE_URL・BASIC_AUTH_PASSWORD・NTFY_TOPIC（任意）
```

## 最初の準備（一度だけ）

必要なもの：`gcloud`、`terraform`（1.6 以上）、Docker（手元でイメージを作るとき）、課金を有効にした GCP プロジェクト。

```bash
gcloud auth login
```

```bash
gcloud auth application-default login
```

1. state 用のバケットを作って `terraform init` する（`projects/terraform/terraform.tfvars` もひな形から作る）

   ```bash
   projects/terraform/scripts/bootstrap.sh <PROJECT_ID> asia-northeast1
   ```

2. `projects/terraform/terraform.tfvars` を確認する（GitHub Actions を使わないなら `github_repository = ""`。通知を使うなら `ntfy_topic`）

3. インフラを作る（Cloud SQL の作成に 10 分ほどかかる）

   ```bash
   terraform -chdir=projects/terraform apply
   ```

   この時点の Cloud Run は仮のイメージ（hello）で動いている。

4. 最初のデプロイ（初期データも入れる）

   ```bash
   projects/terraform/scripts/deploy.sh --seed
   ```

   GitHub Actions でやるなら、下の「GitHub Actions」の設定のあと、Actions の「deploy」を Run workflow で `seed` にチェックを入れて実行。

5. 開く：URL は `terraform -chdir=projects/terraform output -raw service_url`。ユーザー名は `admin`（`basic_auth_user`）、パスワードは次で見る。

   ```bash
   $(terraform -chdir=projects/terraform output -raw basic_auth_password_command)
   ```

## アプリの更新

- **GitHub Actions**：`main` に push すると、`npm run check` → イメージを作って push → マイグレーション → Cloud Run を更新。
  リポジトリの Settings → Secrets and variables → Actions → **Variables** に、次の出力の値を入れておく（入れるまではデプロイの job は飛ばされる）。

  ```bash
  terraform -chdir=projects/terraform output github_actions_variables
  ```

  `GCP_PROJECT_ID`・`GCP_REGION`・`GCP_SERVICE_NAME`・`GCP_WIF_PROVIDER`・`GCP_DEPLOY_SA`。鍵（JSON キー）は使わず、Workload Identity 連携で `github_repository` のリポジトリからだけ入れる。

- **手元から**：`projects/terraform/scripts/deploy.sh`（タグは git のコミット）。Docker が無ければ `USE_CLOUD_BUILD=1 projects/terraform/scripts/deploy.sh`。

- **初期データの投入**（部署・セッションを初期値で上書きするので最初だけ）：`deploy.sh --seed`、または

  ```bash
  gcloud run jobs execute claude-company-migrate --region asia-northeast1 --args=server/seed.ts --wait
  ```

## Mac の Claude Code のフックをクラウドに送る

`hooks/claude-code-hooks.example.json` の送り先 `http://localhost:8787` を Cloud Run の URL に変え、Basic 認証を付ける（`curl -u admin:<パスワード>`）。

```
curl -s -m 5 -u 'admin:<パスワード>' -X POST "https://claude-company-<番号>.asia-northeast1.run.app/api/hooks?host_session=${CLAUDE_CODE_HOST_SESSION_ID:-}" -H 'content-type: application/json' --data-binary @- >/dev/null 2>&1 || true
```

パスワードを設定ファイルに書くので、`~/.claude/settings.json` を共有しないこと。

## クラウドで動かすときの違い・制限

- **自動（Code）の工程は動かない**：サーバーが手元の `claude` CLI と作業フォルダで裏実行する仕組みなので、Cloud Run には CLI もフォルダも無い（工程は失敗になる）。スマホで承認する工程・Webhook・承認ページは使える。
- **1 台だけで動かす**（`max_instance_count = 1`）：画面への通知（SSE）・直近のフックの記録・フローの実行中の状態をメモリに持っているため。0 台から起きるときに数秒かかる。常に起こしておくなら `min_instance_count = 1`（月 数千円増える）。
- **結果のファイル**（`outputs/`）はコンテナの中に書くので、再起動で消える。
- **承認ページ・Webhook の URL** は `PUBLIC_BASE_URL`（Cloud Run の URL）になり、同じ Wi-Fi でなくても開ける。トークンを知っている人は誰でも開けるので URL を共有しないこと。
- **費用の目安**：Cloud SQL db-f1-micro が月 1,500 円前後＋ストレージ・バックアップ、Cloud Run・Artifact Registry・Secret Manager は少量ならほぼ無料枠。

## 設定（`projects/terraform/variables.tf`）

| 変数 | 既定 | 内容 |
| --- | --- | --- |
| `project_id` | （必須） | GCP のプロジェクト ID |
| `region` | `asia-northeast1` | 東京 |
| `service_name` | `claude-company` | Cloud Run のサービス名。リソース名の接頭辞にもなる |
| `github_repository` | `""` | デプロイを許す GitHub リポジトリ（`owner/name`）。空なら GitHub Actions 用の設定を作らない |
| `db_tier` | `db-f1-micro` | Cloud SQL のマシン |
| `basic_auth_user` | `admin` | Basic 認証のユーザー名（パスワードは自動生成） |
| `ntfy_topic` | `""` | ntfy の通知先トピック。空なら通知しない |
| `deletion_protection` | `true` | Cloud SQL・Cloud Run を消せないようにする。片付けるときは `false` で apply してから `terraform destroy` |

## 片付け

```bash
terraform -chdir=projects/terraform apply -var deletion_protection=false
```

```bash
terraform -chdir=projects/terraform destroy
```

state のバケット（`<PROJECT_ID>-tfstate`）は残るので、要らなければ消す。
