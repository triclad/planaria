# launchkit records these in launch.yaml and writes the config files. The Firebase
# config files hold restricted client identifiers, not secrets.

output "project_id" {
  value = var.project_id
}

output "firebase_project" {
  value = google_firebase_project.product.project
}

output "ios_app_id" {
  value = one(google_firebase_apple_app.ios[*].app_id)
}

output "android_app_id" {
  value = one(google_firebase_android_app.android[*].app_id)
}

output "ios_config_b64" {
  value = one(data.google_firebase_apple_app_config.ios[*].config_file_contents)
}

output "android_config_b64" {
  value = one(data.google_firebase_android_app_config.android[*].config_file_contents)
}
