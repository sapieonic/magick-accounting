# Runs offline against mocked providers: terraform init -backend=false && terraform test

mock_provider "aws" {
  mock_data "aws_iam_policy_document" {
    defaults = { json = "{}" }
  }
  mock_resource "aws_s3_bucket" {
    defaults = { arn = "arn:aws:s3:::receipts" }
  }
}

mock_provider "mongodbatlas" {
  mock_resource "mongodbatlas_advanced_cluster" {
    defaults = {
      connection_strings = { standard_srv = "mongodb+srv://acme.abcde.mongodb.net" }
    }
  }
}

mock_provider "vercel" {}

mock_provider "google-beta" {
  mock_resource "google_service_account" {
    defaults = {
      name  = "projects/acme/serviceAccounts/accounting-app@acme.iam.gserviceaccount.com"
      email = "accounting-app@acme.iam.gserviceaccount.com"
    }
  }
  mock_resource "google_service_account_key" {
    defaults = { private_key = "eyJwcml2YXRlX2tleSI6ICJQRU0ifQ==" } # {"private_key": "PEM"}
  }
}

mock_provider "google-beta" {
  alias = "no_user_project_override"
}

variables {
  slug                   = "acme"
  customer_dir           = "./tests/fixtures/acme"
  brand_name             = "Acme"
  domain                 = "acme.example.com"
  email_domain           = "acme.com"
  master_admin_email     = "finance@acme.com"
  github_repo            = "owner/repo"
  vercel_team_id         = "team"
  atlas_org_id           = "org"
  google_billing_account = "billing"
  google_org_id          = "1"
}

run "defaults" {
  assert {
    condition     = local.app_config.NEXT_PUBLIC_APP_NAME == "Acme Accounting" && local.app_config.NEXT_PUBLIC_BRAND_NAME == "Acme"
    error_message = "The app should carry the customer's name."
  }

  assert {
    condition     = startswith(local.app_config.BRAND_LOGO_KEY, "branding/logo-") && startswith(local.app_config.BRAND_ICON_KEY, "branding/icon-")
    error_message = "The build needs the uploaded logo, with the logo standing in for a missing icon."
  }

  assert {
    condition     = nonsensitive(local.app_secrets.MONGODB_URI) == "mongodb+srv://app:${nonsensitive(random_password.database.result)}@acme.abcde.mongodb.net/accounting?retryWrites=true&w=majority"
    error_message = "Wrong database URI."
  }

  assert {
    condition     = nonsensitive(local.app_secrets.FIREBASE_PRIVATE_KEY) == "PEM"
    error_message = "The Firebase key should be unpacked from the service account key."
  }

  assert {
    condition     = !contains(nonsensitive(keys(local.app_secrets)), "DATABRICKS_TOKEN") && !contains(keys(local.app_config), "DATABRICKS_BASE_URL") && local.app_config.NEXT_PUBLIC_RECEIPT_AUTOFILL == "off"
    error_message = "Receipts must not go to an AI endpoint nobody configured."
  }

  assert {
    condition     = contains(google_identity_platform_config.this.authorized_domains, "acme.example.com")
    error_message = "Google sign-in must allow the customer's domain."
  }

  assert {
    condition     = mongodbatlas_advanced_cluster.this.termination_protection_enabled && google_project.this.deletion_policy == "PREVENT"
    error_message = "Customer data should be protected by default."
  }

  assert {
    condition     = vercel_project.this.git_repository.production_branch == "release" && vercel_project.this.preview_deployments_disabled
    error_message = "Customers should only run the release branch."
  }
}

# A different fingerprint replaces the deployment; the mocked provider can't show that.
run "changed_settings_change_the_fingerprint" {
  variables {
    brand_name = "Acme Traders"
  }

  assert {
    condition     = vercel_deployment.this.meta.settings != run.defaults.deployment.settings
    error_message = "New settings only take effect in a new deployment, which the fingerprint triggers."
  }
}

run "separate_icon" {
  variables {
    customer_dir = "./tests/fixtures/with-icon"
  }

  assert {
    condition     = endswith(aws_s3_object.branding["icon"].source, "/icon.png") && endswith(aws_s3_object.branding["logo"].source, "/logo.png")
    error_message = "A customer's own icon should be used for the browser tab."
  }
}

run "demo_cluster" {
  variables {
    atlas_tier = "M0"
  }

  assert {
    condition     = mongodbatlas_advanced_cluster.this.replication_specs[0].region_configs[0].provider_name == "TENANT" && mongodbatlas_advanced_cluster.this.replication_specs[0].region_configs[0].electable_specs.instance_size == "M0"
    error_message = "M0 is a shared (TENANT) cluster."
  }
}

run "protection_can_be_lifted" {
  variables {
    protect_data = false
  }

  assert {
    condition     = !mongodbatlas_advanced_cluster.this.termination_protection_enabled && google_project.this.deletion_policy == "DELETE"
    error_message = "A customer must be removable once protect_data is off."
  }
}

run "dedicated_cluster" {
  variables {
    atlas_tier = "M10"
  }

  assert {
    condition     = mongodbatlas_advanced_cluster.this.backup_enabled && mongodbatlas_advanced_cluster.this.replication_specs[0].region_configs[0].provider_name == "AWS"
    error_message = "Dedicated clusters need backups switched on."
  }
}

run "ai_auto_fill" {
  variables {
    databricks_base_url = "https://example.com/serving-endpoints"
    databricks_token    = "token"
  }

  assert {
    condition     = nonsensitive(local.app_secrets.DATABRICKS_TOKEN) == "token" && local.app_config.DATABRICKS_BASE_URL == "https://example.com/serving-endpoints" && !contains(keys(local.app_config), "NEXT_PUBLIC_RECEIPT_AUTOFILL")
    error_message = "Auto-fill settings should reach the app."
  }
}

run "longest_slug_fits_google_project_id" {
  command = apply

  variables {
    slug = "abcdefghijklmnop"
  }

  assert {
    condition     = length(google_project.this.project_id) <= 30 && length(google_project.this.name) <= 30
    error_message = "Google project ids and names are at most 30 characters."
  }
}

run "rejects_public_email_domain" {
  command = plan
  variables {
    email_domain       = "gmail.com"
    master_admin_email = "someone@gmail.com"
  }
  expect_failures = [var.email_domain]
}

run "rejects_indian_public_email_domain" {
  command = plan
  variables {
    email_domain       = "yahoo.co.in"
    master_admin_email = "someone@yahoo.co.in"
  }
  expect_failures = [var.email_domain]
}

run "accepts_company_domain_resembling_a_provider" {
  command = plan
  variables {
    email_domain       = "live.acme.in"
    master_admin_email = "finance@live.acme.in"
  }
}

run "rejects_slug_google_refuses" {
  command = plan
  variables {
    slug = "ssl-traders"
  }
  expect_failures = [var.slug]
}

run "rejects_two_google_parents" {
  command = plan
  variables {
    google_folder_id = "2"
  }
  expect_failures = [var.google_folder_id]
}

run "rejects_admin_outside_email_domain" {
  command = plan
  variables {
    master_admin_email = "us@example.com"
  }
  expect_failures = [var.master_admin_email]
}

run "rejects_logo_that_is_not_png" {
  command = plan
  variables {
    customer_dir = "./tests/fixtures/not-png"
  }
  expect_failures = [var.customer_dir]
}

run "rejects_half_configured_ai" {
  command = plan
  variables {
    databricks_base_url = "https://example.com/serving-endpoints"
  }
  expect_failures = [var.databricks_base_url]
}
