# GitHub Actions からキー無しでデプロイするための設定（Workload Identity 連携）。
# var.github_repository が空なら作らない

locals {
  github_enabled = var.github_repository != ""
}

resource "google_service_account" "deployer" {
  count        = local.github_enabled ? 1 : 0
  account_id   = "${local.name}-deploy"
  display_name = "claude-company（GitHub Actions のデプロイ用）"
}

resource "google_project_iam_member" "deployer" {
  for_each = local.github_enabled ? toset([
    "roles/run.developer",           # Cloud Run のサービス・ジョブの更新と実行
    "roles/artifactregistry.writer", # イメージの push
  ]) : toset([])
  project = var.project_id
  role    = each.value
  member  = "serviceAccount:${google_service_account.deployer[0].email}"
}

# デプロイしたリビジョンを実行用のサービスアカウントで動かすため
resource "google_service_account_iam_member" "deployer_act_as_runtime" {
  count              = local.github_enabled ? 1 : 0
  service_account_id = google_service_account.runtime.name
  role               = "roles/iam.serviceAccountUser"
  member             = "serviceAccount:${google_service_account.deployer[0].email}"
}

resource "google_iam_workload_identity_pool" "github" {
  count                     = local.github_enabled ? 1 : 0
  workload_identity_pool_id = "github"
  display_name              = "GitHub Actions"
  depends_on                = [google_project_service.apis]
}

resource "google_iam_workload_identity_pool_provider" "github" {
  count                              = local.github_enabled ? 1 : 0
  workload_identity_pool_id          = google_iam_workload_identity_pool.github[0].workload_identity_pool_id
  workload_identity_pool_provider_id = "github-oidc"
  display_name                       = "GitHub OIDC"

  attribute_mapping = {
    "google.subject"       = "assertion.sub"
    "attribute.repository" = "assertion.repository"
    "attribute.ref"        = "assertion.ref"
  }
  # このリポジトリからのトークンだけ受け付ける
  attribute_condition = "assertion.repository == \"${var.github_repository}\""

  oidc {
    issuer_uri = "https://token.actions.githubusercontent.com"
  }
}

resource "google_service_account_iam_member" "github_wif" {
  count              = local.github_enabled ? 1 : 0
  service_account_id = google_service_account.deployer[0].name
  role               = "roles/iam.workloadIdentityUser"
  member             = "principalSet://iam.googleapis.com/${google_iam_workload_identity_pool.github[0].name}/attribute.repository/${var.github_repository}"
}
