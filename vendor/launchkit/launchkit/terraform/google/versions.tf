terraform {
  required_version = ">= 1.16.0"

  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "8.8.0"
    }
    # Firebase projects and apps exist only in the beta provider.
    google-beta = {
      source  = "hashicorp/google-beta"
      version = "8.8.0"
    }
  }

  # launchkit passes bucket and prefix at init: <ops_project>-launch-tfstate, products/<slug>.
  backend "gcs" {}
}

# Both providers bill API quota to the ops project, so the agent works on product
# projects that have no billing account or quota of their own.
provider "google" {
  user_project_override = true
  billing_project       = var.ops_project
}

provider "google-beta" {
  user_project_override = true
  billing_project       = var.ops_project
}
