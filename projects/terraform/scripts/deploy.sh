#!/usr/bin/env bash
# 手元からデプロイする：イメージを作って push → マイグレーション（Cloud Run ジョブ）→ Cloud Run を更新。
#   使い方（~/projects/terraform で）: scripts/deploy.sh [--seed]
#     --seed           マイグレーションのあとに初期データを投入する（既存の部署・セッションを初期値で上書きするので最初だけ）
#   環境変数:
#     USE_CLOUD_BUILD=1  手元の Docker を使わず Cloud Build でイメージを作る
#     APP_DIR=<パス>     アプリ（claude-company）のフォルダ。既定はこのフォルダの隣の ../claude-company
#     TAG=<タグ>         イメージのタグ（既定は git のコミット。未コミットの変更があれば末尾に -dirty-<時刻>）
# 設定（プロジェクト・リージョン・名前）は Terraform の出力から読む。
set -euo pipefail

TF_DIR="$(cd "$(dirname "$0")/.." && pwd)"
APP_DIR="${APP_DIR:-${TF_DIR}/../claude-company}"
if [ ! -f "${APP_DIR}/Dockerfile" ]; then
  echo "アプリのフォルダが見つかりません: ${APP_DIR}（APP_DIR=<claude-company のパス> で指定してください）" >&2
  exit 1
fi
ROOT="$(cd "$APP_DIR" && pwd)"
SEED=0
[ "${1:-}" = "--seed" ] && SEED=1

tf_out() { terraform -chdir="$TF_DIR" output -raw "$1"; }
IMAGE_REPO="$(tf_out image_repository)"
SERVICE="$(tf_out service_name)"
JOB="$(tf_out migrate_job_name)"
REGION="$(tf_out region)"
PROJECT_ID="$(tf_out project_id)"

if [ -z "${TAG:-}" ]; then
  TAG="$(git -C "$ROOT" rev-parse --short HEAD)"
  [ -n "$(git -C "$ROOT" status --porcelain)" ] && TAG="${TAG}-dirty-$(date +%Y%m%d%H%M%S)"
fi
IMAGE="${IMAGE_REPO}/app:${TAG}"
echo "==> image: ${IMAGE}"

if [ "${USE_CLOUD_BUILD:-0}" = "1" ]; then
  gcloud builds submit "$ROOT" --project "$PROJECT_ID" --region "$REGION" --tag "$IMAGE"
else
  gcloud auth configure-docker "${REGION}-docker.pkg.dev" --quiet
  # Cloud Run は amd64。Apple シリコンの Mac でも amd64 で作る
  docker buildx build --platform linux/amd64 -t "$IMAGE" --push "$ROOT"
fi

echo "==> migrate"
gcloud run jobs update "$JOB" --project "$PROJECT_ID" --region "$REGION" --image "$IMAGE" --quiet
gcloud run jobs execute "$JOB" --project "$PROJECT_ID" --region "$REGION" --wait

if [ "$SEED" = "1" ]; then
  echo "==> seed"
  gcloud run jobs execute "$JOB" --project "$PROJECT_ID" --region "$REGION" --args=server/seed.ts --wait
fi

echo "==> deploy"
gcloud run deploy "$SERVICE" --project "$PROJECT_ID" --region "$REGION" --image "$IMAGE" --quiet
echo "==> done: $(tf_out service_url)"
