# --- The customer (customers/<slug>/customer.tfvars) ---

variable "slug" {
  description = "Short id for the customer, used in resource names. Set by customer.sh from its argument. Never change it after the first apply."
  type        = string

  validation {
    condition     = can(regex("^[a-z][a-z0-9-]{1,14}[a-z0-9]$", var.slug))
    error_message = "slug must be 3-16 characters: lowercase letters, digits and hyphens, starting with a letter and not ending with a hyphen."
  }

  validation {
    condition     = !can(regex("--|google|ssl|null|undefined", var.slug))
    error_message = "slug can't contain two hyphens in a row, or google, ssl, null or undefined: Vercel and Google reject those names."
  }
}

variable "customer_dir" {
  description = "Folder holding the customer's logo.png (and optional icon.png). Set by customer.sh."
  type        = string

  validation {
    # The first bytes of every PNG, base64-encoded.
    condition     = try(startswith(filebase64("${var.customer_dir}/logo.png"), "iVBORw0KGg"), false)
    error_message = "logo.png is missing from the customer's folder, or isn't a PNG."
  }

  validation {
    condition     = !fileexists("${var.customer_dir}/icon.png") || try(startswith(filebase64("${var.customer_dir}/icon.png"), "iVBORw0KGg"), false)
    error_message = "icon.png isn't a PNG."
  }
}

variable "brand_name" {
  description = "The customer's name, shown next to the logo and pre-filled as the company on invoices and payslips."
  type        = string

  validation {
    condition     = length(trimspace(var.brand_name)) > 0 && length(var.brand_name) <= 30
    error_message = "brand_name must be 1-30 characters to fit next to the logo."
  }
}

variable "app_name" {
  description = "Name of the app, used in page titles and Telegram messages. Defaults to \"<brand_name> Accounting\"."
  type        = string
  default     = null
}

variable "domain" {
  description = "Where the app is served, e.g. acme.example.com. Google sign-in only works on this domain."
  type        = string

  validation {
    condition     = can(regex("^([a-z0-9]([a-z0-9-]*[a-z0-9])?\\.)+[a-z]{2,}$", var.domain))
    error_message = "domain must be a bare lowercase host name, without https:// or a path."
  }
}

variable "email_domain" {
  description = "Everyone with a Google account on this email domain can sign in. Only read on the very first sign-in; after that, admins manage domains in the app."
  type        = string

  validation {
    condition     = can(regex("^([a-z0-9]([a-z0-9-]*[a-z0-9])?\\.)+[a-z]{2,}$", var.email_domain))
    error_message = "email_domain must be a bare lowercase domain, e.g. acme.com."
  }

  # Common providers, not all of them: the domain must belong to the customer.
  validation {
    condition     = !can(regex("^(gmail|googlemail|outlook|hotmail|live|msn|yahoo|ymail|rocketmail|icloud|me|mac|aol|gmx|proton|protonmail|pm|rediff|rediffmail|zoho|zohomail|yandex|mail|fastmail|sify|indiatimes)\\.(com|in|me|net|org|co|ru|de|fr|eu|com?\\.[a-z]{2})$", var.email_domain))
    error_message = "email_domain is a public email provider: anyone with such an address could sign in to the customer's books."
  }
}

variable "master_admin_email" {
  description = "Becomes the master admin if this is their first sign-in; changing it later promotes nobody. Has to be on email_domain, or that sign-in is refused."
  type        = string

  validation {
    condition     = var.master_admin_email == lower(var.master_admin_email) && endswith(var.master_admin_email, "@${var.email_domain}")
    error_message = "master_admin_email must be lowercase and on email_domain."
  }
}

variable "atlas_tier" {
  description = "MongoDB cluster: FLEX (shared, 5 GB, daily backups), M10 or larger (dedicated), or M0 (free, no backups: demos only)."
  type        = string
  default     = "FLEX"

  validation {
    condition     = can(regex("^(M0|FLEX|M[1-9][0-9]+)$", var.atlas_tier))
    error_message = "atlas_tier must be M0, FLEX, or a dedicated size such as M10."
  }
}

variable "protect_data" {
  description = "Refuse to delete the database cluster and Google project. Set to false, and apply, before destroying a customer."
  type        = bool
  default     = true
}

variable "release_branch" {
  description = "Git branch the customer runs. Pushing to it deploys every customer on it."
  type        = string
  default     = "release"
}

# --- The same for every customer (customers/_shared.tfvars) ---

variable "github_repo" {
  description = "Repository Vercel deploys, as owner/name. Vercel's GitHub app needs access to it."
  type        = string
}

variable "vercel_team_id" {
  description = "Vercel team slug or id that owns the projects."
  type        = string
}

variable "atlas_org_id" {
  description = "MongoDB Atlas organization id."
  type        = string
}

variable "google_billing_account" {
  description = "Google Cloud billing account id. Firebase Authentication can only be set up by Terraform in projects with billing."
  type        = string
}

variable "google_org_id" {
  description = "Google Cloud organization id to create projects in. Set this or google_folder_id."
  type        = string
  default     = null
}

variable "google_folder_id" {
  description = "Google Cloud folder id to create projects in. Set this or google_org_id."
  type        = string
  default     = null

  validation {
    condition     = (var.google_folder_id == null) != (var.google_org_id == null)
    error_message = "Set exactly one of google_org_id and google_folder_id."
  }
}

variable "aws_region" {
  description = "AWS region for the receipts bucket."
  type        = string
  default     = "ap-south-1"
}

variable "atlas_region" {
  description = "Atlas name of the AWS region for the database."
  type        = string
  default     = "AP_SOUTH_1"
}

variable "vercel_region" {
  description = "Vercel region the app's functions run in. Keep it next to the database."
  type        = string
  default     = "bom1"
}

variable "atlas_allowed_cidrs" {
  description = "Addresses that may connect to the database. Vercel functions have no fixed addresses by default, so access is open and rests on the generated password and TLS."
  type        = set(string)
  default     = ["0.0.0.0/0"]
}

variable "databricks_base_url" {
  description = "Databricks serving endpoint for AI receipt auto-fill. Customers' receipts are sent there. Leave unset, along with databricks_token, to go without auto-fill."
  type        = string
  default     = null

  validation {
    condition     = (var.databricks_base_url == null) == (var.databricks_token == null)
    error_message = "Set both databricks_base_url and databricks_token, or neither."
  }
}

variable "databricks_model" {
  description = "Model endpoint name for auto-fill."
  type        = string
  default     = "databricks-claude-sonnet-4-6"
}

variable "databricks_token" {
  description = "Databricks token. Pass it as TF_VAR_databricks_token, never in a file."
  type        = string
  default     = null
  sensitive   = true
}
