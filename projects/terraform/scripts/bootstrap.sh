#!/usr/bin/env bash
# 最初に一度だけ：Terraform の state を置く GCS バケットを作り、terraform init する。
#   使い方: projects/terraform/scripts/bootstrap.sh <PROJECT_ID> [REGION]
set -euo pipefail

PROJECT_ID="${1:?PROJECT_ID を指定してください}"
REGION="${2:-asia-northeast1}"
BUCKET="${PROJECT_ID}-tfstate"
TF_DIR="$(cd "$(dirname "$0")/.." && pwd)"

gcloud services enable storage.googleapis.com --project "$PROJECT_ID"

if ! gcloud storage buckets describe "gs://${BUCKET}" --project "$PROJECT_ID" >/dev/null 2>&1; then
  gcloud storage buckets create "gs://${BUCKET}" \
    --project "$PROJECT_ID" --location "$REGION" \
    --uniform-bucket-level-access --public-access-prevention
  # state を壊したときに戻せるよう世代を残す
  gcloud storage buckets update "gs://${BUCKET}" --versioning
fi

echo "bucket = \"${BUCKET}\"" > "${TF_DIR}/backend.hcl"

if [ ! -f "${TF_DIR}/terraform.tfvars" ]; then
  sed -e "s/your-gcp-project-id/${PROJECT_ID}/" -e "s/asia-northeast1/${REGION}/" \
    "${TF_DIR}/terraform.tfvars.example" > "${TF_DIR}/terraform.tfvars"
  echo "terraform.tfvars を作りました。必要なら書き換えてください: ${TF_DIR}/terraform.tfvars"
fi

terraform -chdir="$TF_DIR" init -backend-config=backend.hcl
echo "次は: terraform -chdir=projects/terraform apply"
