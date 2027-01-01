resource "google_project" "this" {
  provider = google-beta.no_user_project_override

  project_id          = local.unique_name
  name                = local.name
  org_id              = var.google_org_id
  folder_id           = var.google_folder_id
  billing_account     = var.google_billing_account
  auto_create_network = false
  deletion_policy     = var.protect_data ? "PREVENT" : "DELETE"

  labels = {
    firebase = "enabled" # lists the project in the Firebase console
  }
}

resource "google_project_service" "this" {
  provider = google-beta.no_user_project_override
  for_each = toset([
    "cloudbilling.googleapis.com",
    "cloudresourcemanager.googleapis.com",
    "firebase.googleapis.com",
    "iam.googleapis.com",
    "identitytoolkit.googleapis.com",
    "serviceusage.googleapis.com",
  ])

  project            = google_project.this.project_id
  service            = each.key
  disable_on_destroy = false
}

resource "google_firebase_project" "this" {
  provider = google-beta
  project  = google_project.this.project_id

  depends_on = [google_project_service.this]
}

resource "google_firebase_web_app" "this" {
  provider     = google-beta
  project      = google_firebase_project.this.project
  display_name = local.app_name
}

data "google_firebase_web_app_config" "this" {
  provider   = google-beta
  project    = google_firebase_project.this.project
  web_app_id = google_firebase_web_app.this.app_id
}

# Turns Firebase Authentication on and limits it to the customer's domain. The
# Google provider itself is switched on by hand once (see README.md): it needs an
# OAuth client, which the Firebase console creates and Terraform can't.
resource "google_identity_platform_config" "this" {
  provider = google-beta
  project  = google_firebase_project.this.project

  authorized_domains = [
    var.domain,
    "${google_project.this.project_id}.firebaseapp.com", # hosts the sign-in popup
  ]
}

# The app only verifies sign-in tokens, which needs a service account's identity
# but no permissions, so it is given no roles.
resource "google_service_account" "app" {
  provider     = google-beta
  project      = google_firebase_project.this.project
  account_id   = "accounting-app"
  display_name = "Accounting app"
}

resource "google_service_account_key" "app" {
  provider           = google-beta
  service_account_id = google_service_account.app.name
}
