# launchkit writes these into a tfvars JSON file from launch.yaml; do not set them by hand.

variable "project_id" {
  description = "The product's GCP project (google.gcp_project)."
  type        = string
}

variable "display_name" {
  description = "Product display name (product.name)."
  type        = string
}

variable "ops_project" {
  description = "The operations project that bills API quota and holds Terraform state."
  type        = string
}

variable "agent_email" {
  description = "The launch-agent service account; made Owner of the product project. Empty to skip."
  type        = string
  default     = ""
}

variable "create_project" {
  description = "Manage the project itself. Needs an identity that can create projects (owner, or an org/folder grant)."
  type        = bool
  default     = false
}

variable "project_parent" {
  description = "organizations/<id> or folders/<id> for a created project; empty for none."
  type        = string
  default     = ""
}

variable "billing_account" {
  description = "Billing account for a created project; empty for none (Firebase Spark works without one)."
  type        = string
  default     = ""
}

variable "ios_bundle_id" {
  type    = string
  default = ""
}

variable "ios_app_store_id" {
  type    = string
  default = ""
}

variable "ios_team_id" {
  type    = string
  default = ""
}

variable "android_package" {
  type    = string
  default = ""
}

variable "access" {
  description = "People and groups who work on the product (google.access): IAM member and role."
  type = list(object({
    member = string
    role   = string
  }))
  default = []
}

variable "adopt" {
  description = "Existing resources to import instead of creating, found by launchkit through the APIs."
  type = object({
    project        = bool
    firebase       = bool
    ios_app_id     = string
    android_app_id = string
  })
  default = {
    project        = false
    firebase       = false
    ios_app_id     = ""
    android_app_id = ""
  }
}
