locals {
  # Readable in the Vercel dashboard. NEXT_PUBLIC_* ends up in the browser.
  app_config = merge(
    {
      NEXT_PUBLIC_APP_NAME   = local.app_name
      NEXT_PUBLIC_BRAND_NAME = var.brand_name
      BRAND_LOGO_KEY         = aws_s3_object.branding["logo"].key
      BRAND_ICON_KEY         = aws_s3_object.branding["icon"].key

      NEXT_PUBLIC_FIREBASE_API_KEY             = data.google_firebase_web_app_config.this.api_key
      NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN         = data.google_firebase_web_app_config.this.auth_domain
      NEXT_PUBLIC_FIREBASE_PROJECT_ID          = google_project.this.project_id
      NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID = data.google_firebase_web_app_config.this.messaging_sender_id
      NEXT_PUBLIC_FIREBASE_APP_ID              = google_firebase_web_app.this.app_id

      FIREBASE_PROJECT_ID   = google_project.this.project_id
      FIREBASE_CLIENT_EMAIL = google_service_account.app.email

      S3_BUCKET_NAME    = aws_s3_bucket.receipts.bucket
      S3_REGION         = var.aws_region
      AWS_ACCESS_KEY_ID = aws_iam_access_key.app.id

      MASTER_ADMIN_EMAIL     = var.master_admin_email
      INITIAL_ALLOWED_DOMAIN = var.email_domain
    },
    # Without AI the app doesn't offer to read receipts.
    var.databricks_base_url == null ? {
      NEXT_PUBLIC_RECEIPT_AUTOFILL = "off"
      } : {
      DATABRICKS_BASE_URL = var.databricks_base_url
      DATABRICKS_MODEL    = var.databricks_model
    },
  )

  # Write-only once saved in Vercel.
  app_secrets = merge(
    {
      MONGODB_URI           = local.mongodb_uri
      FIREBASE_PRIVATE_KEY  = jsondecode(base64decode(google_service_account_key.app.private_key)).private_key
      AWS_SECRET_ACCESS_KEY = aws_iam_access_key.app.secret
    },
    nonsensitive(var.databricks_token == null) ? {} : { DATABRICKS_TOKEN = var.databricks_token },
  )
}

resource "vercel_project" "this" {
  name         = local.name
  framework    = "nextjs"
  node_version = "22.x"

  git_repository = {
    type              = "github"
    repo              = var.github_repo
    production_branch = var.release_branch
  }

  # Only the release branch deploys. Pull requests are previewed by our own project.
  preview_deployments_disabled = true

  # Don't announce customers on the GitHub repository.
  git_comments = {
    on_commit       = false
    on_pull_request = false
  }
  git_provider_options = {
    create_deployments = false
    git_commit_status  = false
  }

  resource_config = {
    function_default_regions = [var.vercel_region]
  }

  # Vercel's own *.vercel.app addresses ask for a team login; the domain is public.
  vercel_authentication = {
    deployment_type = "standard_protection_new"
  }
}

resource "vercel_project_environment_variables" "this" {
  project_id = vercel_project.this.id

  variables = concat(
    [for key, value in local.app_config : {
      key       = key
      value     = value
      target    = ["production"]
      sensitive = false
    }],
    [for key, value in local.app_secrets : {
      key       = key
      value     = value
      target    = ["production"]
      sensitive = true
    }],
  )
}

resource "vercel_project_domain" "this" {
  project_id = vercel_project.this.id
  domain     = var.domain
}

data "vercel_domain_config" "this" {
  project_id_or_name = vercel_project.this.id
  domain             = vercel_project_domain.this.domain
}

resource "vercel_deployment" "this" {
  project_id = vercel_project.this.id
  ref        = var.release_branch
  production = true

  # Settings only reach the app in a new build, so a change to any of them
  # replaces the deployment. Vercel may reuse an earlier deployment of the same
  # commit; it would come back with the old fingerprint, which fails the apply
  # instead of leaving the customer on the old settings unnoticed.
  meta = {
    settings = nonsensitive(sha256(jsonencode([local.app_config, local.app_secrets, var.vercel_region])))
  }

  depends_on = [
    vercel_project_environment_variables.this,
    vercel_project_domain.this,
    aws_iam_user_policy.app,
    mongodbatlas_project_ip_access_list.this,
  ]
}
