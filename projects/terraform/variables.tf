variable "project_id" {
  description = "GCP のプロジェクト ID"
  type        = string
}

variable "region" {
  description = "リージョン（Cloud Run・Cloud SQL・Artifact Registry をまとめて置く）"
  type        = string
  default     = "asia-northeast1"
}

variable "service_name" {
  description = "Cloud Run のサービス名（リソース名の接頭辞にも使う）"
  type        = string
  default     = "claude-company"
}

variable "github_repository" {
  description = "デプロイを許す GitHub リポジトリ（owner/name）。空なら GitHub Actions 用の設定を作らない"
  type        = string
  default     = ""
}

variable "db_tier" {
  description = "Cloud SQL のマシン（db-f1-micro が最安。重くなったら db-g1-small など）"
  type        = string
  default     = "db-f1-micro"
}

variable "basic_auth_user" {
  description = "画面と API にかける Basic 認証のユーザー名（パスワードは自動生成して Secret Manager に入れる）"
  type        = string
  default     = "admin"
}

variable "ntfy_topic" {
  description = "ntfy の通知先トピック（空なら通知しない）。推測されにくい名前にする"
  type        = string
  default     = ""
}

variable "deletion_protection" {
  description = "Cloud SQL・Cloud Run を terraform destroy で消せないようにする"
  type        = bool
  default     = true
}
