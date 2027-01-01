output "url" {
  value = "https://${var.domain}"
}

output "dns_records" {
  description = "Records to add where the domain's DNS is managed. Not needed if Vercel manages it."
  value = concat(
    [{ type = "CNAME", name = var.domain, value = data.vercel_domain_config.this.recommended_cname }],
    [for v in coalesce(vercel_project_domain.this.verification, []) : { type = v.type, name = v.domain, value = v.value }],
  )
}

output "enable_google_sign_in" {
  description = "Open this once and turn on the Google provider."
  value       = "https://console.firebase.google.com/project/${google_project.this.project_id}/authentication/providers"
}

output "receipts_bucket" {
  value = aws_s3_bucket.receipts.bucket
}

# For migration scripts: customer.sh <slug> output -raw mongodb_uri
output "mongodb_uri" {
  value     = local.mongodb_uri
  sensitive = true
}
