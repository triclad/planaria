locals {
  services = toset([
    "cloudresourcemanager.googleapis.com",
    "serviceusage.googleapis.com",
    "firebase.googleapis.com",
    "firebaseinstallations.googleapis.com",
    "analyticsadmin.googleapis.com",
    "bigquery.googleapis.com",
  ])
  org_id    = startswith(var.project_parent, "organizations/") ? trimprefix(var.project_parent, "organizations/") : null
  folder_id = startswith(var.project_parent, "folders/") ? trimprefix(var.project_parent, "folders/") : null
}

# --- Project -----------------------------------------------------------------------------

resource "google_project" "product" {
  count           = var.create_project ? 1 : 0
  project_id      = var.project_id
  name            = var.display_name
  org_id          = local.org_id
  folder_id       = local.folder_id
  billing_account = var.billing_account == "" ? null : var.billing_account
  deletion_policy = "PREVENT"
}

import {
  for_each = var.create_project && var.adopt.project ? toset(["product"]) : toset([])
  to       = google_project.product[0]
  id       = var.project_id
}

resource "google_project_service" "product" {
  for_each           = local.services
  project            = var.project_id
  service            = each.value
  disable_on_destroy = false
  depends_on         = [google_project.product]
}

resource "google_project_iam_member" "agent_owner" {
  count      = var.agent_email == "" ? 0 : 1
  project    = var.project_id
  role       = "roles/owner"
  member     = "serviceAccount:${var.agent_email}"
  depends_on = [google_project.product]
}

resource "google_project_iam_member" "access" {
  for_each   = { for a in var.access : "${a.role}|${a.member}" => a }
  project    = var.project_id
  role       = each.value.role
  member     = each.value.member
  depends_on = [google_project.product]
}

# --- Firebase ----------------------------------------------------------------------------

resource "google_firebase_project" "product" {
  provider   = google-beta
  project    = var.project_id
  depends_on = [google_project_service.product]
}

import {
  for_each = var.adopt.firebase ? toset(["product"]) : toset([])
  provider = google-beta
  to       = google_firebase_project.product
  id       = "projects/${var.project_id}"
}

resource "google_firebase_apple_app" "ios" {
  provider        = google-beta
  count           = var.ios_bundle_id == "" ? 0 : 1
  project         = var.project_id
  display_name    = "${var.display_name} iOS"
  bundle_id       = var.ios_bundle_id
  app_store_id    = var.ios_app_store_id == "" ? null : var.ios_app_store_id
  team_id         = var.ios_team_id == "" ? null : var.ios_team_id
  deletion_policy = "ABANDON"
  depends_on      = [google_firebase_project.product]
}

import {
  for_each = var.ios_bundle_id != "" && var.adopt.ios_app_id != "" ? toset([var.adopt.ios_app_id]) : toset([])
  provider = google-beta
  to       = google_firebase_apple_app.ios[0]
  id       = "projects/${var.project_id}/iosApps/${each.value}"
}

resource "google_firebase_android_app" "android" {
  provider        = google-beta
  count           = var.android_package == "" ? 0 : 1
  project         = var.project_id
  display_name    = "${var.display_name} Android"
  package_name    = var.android_package
  deletion_policy = "ABANDON"
  depends_on      = [google_firebase_project.product]
}

import {
  for_each = var.android_package != "" && var.adopt.android_app_id != "" ? toset([var.adopt.android_app_id]) : toset([])
  provider = google-beta
  to       = google_firebase_android_app.android[0]
  id       = "projects/${var.project_id}/androidApps/${each.value}"
}

data "google_firebase_apple_app_config" "ios" {
  provider = google-beta
  count    = length(google_firebase_apple_app.ios)
  app_id   = google_firebase_apple_app.ios[0].app_id
  project  = var.project_id
}

data "google_firebase_android_app_config" "android" {
  provider = google-beta
  count    = length(google_firebase_android_app.android)
  app_id   = google_firebase_android_app.android[0].app_id
  project  = var.project_id
}
