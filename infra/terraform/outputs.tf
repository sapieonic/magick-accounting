output "url" {
  value = "https://${var.domain}"
}

output "dns_records" {
  description = "What to add where the domain's DNS is managed: the CNAME, or for a bare domain (acme.com) the A records, plus any ownership records. Not needed if Vercel manages the DNS."
  value = {
    cname       = { name = var.domain, value = data.vercel_domain_config.this.recommended_cname }
    bare_domain = { name = var.domain, a_records = data.vercel_domain_config.this.recommended_ipv4s }
    ownership   = [for v in coalesce(vercel_project_domain.this.verification, []) : { type = v.type, name = v.domain, value = v.value }]
  }
}

output "enable_google_sign_in" {
  description = "Open this once and turn on the Google provider."
  value       = "https://console.firebase.google.com/project/${google_project.this.project_id}/authentication/providers"
}

output "google_sign_in_audience" {
  description = "Check here that the audience is External and in production, or only your own organization can sign in."
  value       = "https://console.cloud.google.com/auth/audience?project=${google_project.this.project_id}"
}

output "receipts_bucket" {
  value = aws_s3_bucket.receipts.bucket
}

# For migration scripts: customer.sh <slug> output -raw mongodb_uri
output "mongodb_uri" {
  value     = local.mongodb_uri
  sensitive = true
}

output "deployment" {
  description = "The deployment Terraform last made. Later pushes to the release branch deploy on their own."
  value = {
    id       = vercel_deployment.this.id
    settings = vercel_deployment.this.meta.settings
  }
}
