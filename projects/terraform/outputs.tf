output "service_url" {
  description = "アプリの URL"
  value       = google_cloud_run_v2_service.app.uri
}

output "public_base_url" {
  description = "承認ページ・Webhook の URL の土台（PUBLIC_BASE_URL）。service_url と同じになるはず"
  value       = local.service_url
}

output "image_repository" {
  description = "イメージの push 先（この後ろに /app:<タグ>）"
  value       = local.image_repo
}

output "service_name" {
  value = google_cloud_run_v2_service.app.name
}

output "migrate_job_name" {
  value = google_cloud_run_v2_job.migrate.name
}

output "basic_auth_user" {
  value = var.basic_auth_user
}

output "basic_auth_password_command" {
  description = "Basic 認証のパスワードを見るコマンド"
  value       = "gcloud secrets versions access latest --secret=${google_secret_manager_secret.app["BASIC_AUTH_PASSWORD"].secret_id} --project=${var.project_id}"
}

output "github_actions_variables" {
  description = "GitHub リポジトリの Variables（Settings → Secrets and variables → Actions → Variables）に入れる値"
  value = local.github_enabled ? {
    GCP_PROJECT_ID   = var.project_id
    GCP_REGION       = var.region
    GCP_SERVICE_NAME = local.name
    GCP_WIF_PROVIDER = google_iam_workload_identity_pool_provider.github[0].name
    GCP_DEPLOY_SA    = google_service_account.deployer[0].email
  } : null
}

output "project_id" {
  value = var.project_id
}

output "region" {
  value = var.region
}
