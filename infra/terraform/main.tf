# One customer's deployment: database (atlas.tf), receipts bucket (aws.tf),
# sign-in (firebase.tf) and the app itself (vercel.tf). Each customer has their
# own state, so nothing here is shared between them.

# Keeps globally unique names (bucket, Google project) free of clashes.
resource "random_id" "suffix" {
  byte_length = 3
}

locals {
  name        = "${var.slug}-accounting"
  unique_name = "${var.slug}-acct-${random_id.suffix.hex}" # 28 characters at most; Google allows 30
  app_name    = coalesce(var.app_name, "${var.brand_name} Accounting")

  # The build replaces the default logo with these (scripts/apply-branding.mjs).
  logo_path = "${var.customer_dir}/logo.png"
  icon_path = fileexists("${var.customer_dir}/icon.png") ? "${var.customer_dir}/icon.png" : local.logo_path
}
