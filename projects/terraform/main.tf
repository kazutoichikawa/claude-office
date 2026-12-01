data "google_project" "this" {}

locals {
  name = var.service_name
  # Cloud Run の URL は「サービス名-プロジェクト番号.リージョン.run.app」で決まるので、作る前から分かる
  # （スマホの承認ページ・工程の Webhook の URL の土台 PUBLIC_BASE_URL に使う）
  service_url  = "https://${local.name}-${data.google_project.this.number}.${var.region}.run.app"
  image_repo   = "${var.region}-docker.pkg.dev/${var.project_id}/${google_artifact_registry_repository.app.repository_id}"
  # 最初の apply ではアプリのイメージがまだ無いので仮のイメージで作る。以降のイメージ更新はデプロイ（GitHub Actions / deploy.sh）の役目
  bootstrap_image = "us-docker.pkg.dev/cloudrun/container/hello"
}

# ---------------------------------------------------------------- API

resource "google_project_service" "apis" {
  for_each = toset([
    "run.googleapis.com",
    "sqladmin.googleapis.com",
    "artifactregistry.googleapis.com",
    "secretmanager.googleapis.com",
    "cloudbuild.googleapis.com",
    "iam.googleapis.com",
    "iamcredentials.googleapis.com",
    "sts.googleapis.com",
  ])
  service            = each.value
  disable_on_destroy = false
}

# ---------------------------------------------------------------- イメージ置き場

resource "google_artifact_registry_repository" "app" {
  repository_id = local.name
  location      = var.region
  format        = "DOCKER"
  description   = "claude-company のコンテナイメージ"

  # 古いイメージを溜めない（新しい 10 個を残す）
  cleanup_policies {
    id     = "keep-recent"
    action = "KEEP"
    most_recent_versions {
      keep_count = 10
    }
  }
  cleanup_policies {
    id     = "delete-old"
    action = "DELETE"
    condition {
      older_than = "2592000s" # 30 日
    }
  }

  depends_on = [google_project_service.apis]
}

# ---------------------------------------------------------------- DB（Cloud SQL for PostgreSQL）

resource "google_sql_database_instance" "db" {
  name                = "${local.name}-db"
  database_version    = "POSTGRES_17"
  region              = var.region
  deletion_protection = var.deletion_protection

  settings {
    tier              = var.db_tier
    edition           = "ENTERPRISE" # db-f1-micro などの共有コアは ENTERPRISE のみ
    availability_type = "ZONAL"
    disk_type         = "PD_SSD"
    disk_size         = 10
    disk_autoresize   = true

    backup_configuration {
      enabled                        = true
      point_in_time_recovery_enabled = true
      start_time                     = "18:00" # UTC（日本時間 3:00）
      transaction_log_retention_days = 7
      backup_retention_settings {
        retained_backups = 7
      }
    }

    # 公開 IP はあるが許可するネットワークは無し。Cloud Run からは Cloud SQL の接続（IAM で認証）だけで繋ぐ
    ip_configuration {
      ipv4_enabled = true
      ssl_mode     = "ENCRYPTED_ONLY"
    }

    maintenance_window {
      day  = 7 # 日曜
      hour = 19 # UTC（日本時間 月曜 4:00）
    }
  }

  depends_on = [google_project_service.apis]
}

resource "google_sql_database" "app" {
  name     = "claude_company"
  instance = google_sql_database_instance.db.name
}

resource "random_password" "db" {
  length  = 32
  special = false
}

resource "google_sql_user" "app" {
  name     = "claude_company"
  instance = google_sql_database_instance.db.name
  password = random_password.db.result
}

# ---------------------------------------------------------------- シークレット

resource "random_password" "basic_auth" {
  length  = 24
  special = false
}

locals {
  # Cloud Run では Cloud SQL に Unix ソケット（/cloudsql/<接続名>）で繋ぐ。
  # ホスト名の localhost は URL の形を保つためのもので、?host= のソケットが優先される
  database_url = format(
    "postgres://%s:%s@localhost/%s?host=/cloudsql/%s",
    google_sql_user.app.name,
    random_password.db.result,
    google_sql_database.app.name,
    google_sql_database_instance.db.connection_name,
  )

  # 環境変数名 → 値。名前の一覧は for_each に使うので値（秘密）とは別に持つ
  secret_names = concat(["DATABASE_URL", "BASIC_AUTH_PASSWORD"], var.ntfy_topic == "" ? [] : ["NTFY_TOPIC"])
  secrets = {
    DATABASE_URL        = local.database_url
    BASIC_AUTH_PASSWORD = random_password.basic_auth.result
    NTFY_TOPIC          = var.ntfy_topic
  }
}

resource "google_secret_manager_secret" "app" {
  for_each  = toset(local.secret_names)
  secret_id = "${local.name}-${lower(replace(each.key, "_", "-"))}"
  replication {
    auto {}
  }
  depends_on = [google_project_service.apis]
}

resource "google_secret_manager_secret_version" "app" {
  for_each    = google_secret_manager_secret.app
  secret      = each.value.id
  secret_data = local.secrets[each.key]
}

# ---------------------------------------------------------------- 実行用のサービスアカウント

resource "google_service_account" "runtime" {
  account_id   = "${local.name}-run"
  display_name = "claude-company（Cloud Run の実行用）"
}

resource "google_project_iam_member" "runtime_sql" {
  project = var.project_id
  role    = "roles/cloudsql.client"
  member  = "serviceAccount:${google_service_account.runtime.email}"
}

resource "google_secret_manager_secret_iam_member" "runtime" {
  for_each  = google_secret_manager_secret.app
  secret_id = each.value.id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.runtime.email}"
}

# ---------------------------------------------------------------- Cloud Run（API + 画面）

locals {
  plain_env = {
    NODE_ENV        = "production"
    PUBLIC_BASE_URL = local.service_url
    BASIC_AUTH_USER = var.basic_auth_user
  }
}

resource "google_cloud_run_v2_service" "app" {
  name                = local.name
  location            = var.region
  ingress             = "INGRESS_TRAFFIC_ALL"
  deletion_protection = var.deletion_protection

  template {
    service_account = google_service_account.runtime.email
    # 画面への通知（SSE）・直近のフックの記録・フローの実行はメモリに持っているので 1 台だけで動かす
    scaling {
      min_instance_count = 0
      max_instance_count = 1
    }
    # SSE をつなぎっぱなしにするので、リクエストの上限を最大（60 分）に
    timeout                          = "3600s"
    max_instance_request_concurrency = 80

    volumes {
      name = "cloudsql"
      cloud_sql_instance {
        instances = [google_sql_database_instance.db.connection_name]
      }
    }

    containers {
      image = local.bootstrap_image

      ports {
        container_port = 8080
      }

      resources {
        limits = {
          cpu    = "1"
          memory = "512Mi"
        }
        cpu_idle = true # リクエストの無いときは CPU を割り当てない（安くする）
      }

      dynamic "env" {
        for_each = local.plain_env
        content {
          name  = env.key
          value = env.value
        }
      }

      dynamic "env" {
        for_each = google_secret_manager_secret.app
        content {
          name = env.key
          value_source {
            secret_key_ref {
              secret  = env.value.secret_id
              version = "latest"
            }
          }
        }
      }

      volume_mounts {
        name       = "cloudsql"
        mount_path = "/cloudsql"
      }
    }
  }

  lifecycle {
    # イメージはデプロイで差し替えるので Terraform は触らない
    ignore_changes = [
      template[0].containers[0].image,
      client,
      client_version,
    ]
  }

  depends_on = [
    google_project_iam_member.runtime_sql,
    google_secret_manager_secret_iam_member.runtime,
    google_secret_manager_secret_version.app,
  ]
}

# アプリ側で Basic 認証をかけるので、Cloud Run 自体は誰でも呼べるようにする
# （スマホの承認ページ・工程の Webhook・Mac の Claude Code のフックが外から届くように）
resource "google_cloud_run_v2_service_iam_member" "public" {
  name     = google_cloud_run_v2_service.app.name
  location = var.region
  role     = "roles/run.invoker"
  member   = "allUsers"
}

# ---------------------------------------------------------------- マイグレーション用の Cloud Run ジョブ

resource "google_cloud_run_v2_job" "migrate" {
  name                = "${local.name}-migrate"
  location            = var.region
  deletion_protection = var.deletion_protection

  template {
    task_count = 1
    template {
      service_account = google_service_account.runtime.email
      max_retries     = 0
      timeout         = "600s"

      volumes {
        name = "cloudsql"
        cloud_sql_instance {
          instances = [google_sql_database_instance.db.connection_name]
        }
      }

      containers {
        image = local.bootstrap_image
        # 初期データの投入は args を server/seed.ts に差し替えて実行する（README 参照）
        command = ["node", "--import", "tsx"]
        args    = ["server/migrate.ts"]

        env {
          name = "DATABASE_URL"
          value_source {
            secret_key_ref {
              secret  = google_secret_manager_secret.app["DATABASE_URL"].secret_id
              version = "latest"
            }
          }
        }

        volume_mounts {
          name       = "cloudsql"
          mount_path = "/cloudsql"
        }
      }
    }
  }

  lifecycle {
    ignore_changes = [
      template[0].template[0].containers[0].image,
      client,
      client_version,
    ]
  }

  depends_on = [
    google_project_iam_member.runtime_sql,
    google_secret_manager_secret_iam_member.runtime,
    google_secret_manager_secret_version.app,
  ]
}
