terraform {
  required_version = ">= 1.6"

  required_providers {
    google = {
      source  = "hashicorp/google"
      version = ">= 6.0, < 8.0"
    }
    random = {
      source  = "hashicorp/random"
      version = "~> 3.6"
    }
  }

  # state は GCS に置く。bucket は `terraform init -backend-config=backend.hcl` で渡す
  # （projects/terraform/scripts/bootstrap.sh がバケットと backend.hcl を作る）
  backend "gcs" {
    prefix = "claude-company"
  }
}

provider "google" {
  project = var.project_id
  region  = var.region
}
