resource "aws_s3_bucket" "receipts" {
  bucket = "${local.unique_name}-receipts"
  # force_destroy stays off: a bucket that still holds receipts can't be deleted.
}

resource "aws_s3_bucket_ownership_controls" "receipts" {
  bucket = aws_s3_bucket.receipts.id

  rule {
    object_ownership = "BucketOwnerEnforced"
  }
}

resource "aws_s3_bucket_public_access_block" "receipts" {
  bucket = aws_s3_bucket.receipts.id

  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_server_side_encryption_configuration" "receipts" {
  bucket = aws_s3_bucket.receipts.id

  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }
  }
}

resource "aws_s3_bucket_lifecycle_configuration" "receipts" {
  bucket = aws_s3_bucket.receipts.id

  rule {
    id     = "CleanupIncompleteUploads"
    status = "Enabled"

    filter {}

    abort_incomplete_multipart_upload {
      days_after_initiation = 1
    }
  }
}

# The logo is read by the build. Its hash is in the key, so a new logo changes
# the app's settings and triggers a deployment.
resource "aws_s3_object" "branding" {
  for_each = {
    logo = local.logo_path
    icon = local.icon_path
  }

  bucket       = aws_s3_bucket.receipts.id
  key          = "branding/${each.key}-${filemd5(each.value)}.png"
  source       = each.value
  content_type = "image/png"

  lifecycle {
    create_before_destroy = true
  }
}

resource "aws_iam_user" "app" {
  name = "${local.unique_name}-app"
}

data "aws_iam_policy_document" "app" {
  statement {
    actions   = ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"]
    resources = ["${aws_s3_bucket.receipts.arn}/receipts/*"]
  }

  statement {
    actions   = ["s3:GetObject"]
    resources = ["${aws_s3_bucket.receipts.arn}/branding/*"]
  }

  statement {
    actions   = ["s3:GetBucketLocation"]
    resources = [aws_s3_bucket.receipts.arn]
  }
}

resource "aws_iam_user_policy" "app" {
  name   = "receipts"
  user   = aws_iam_user.app.name
  policy = data.aws_iam_policy_document.app.json
}

resource "aws_iam_access_key" "app" {
  user = aws_iam_user.app.name
}
