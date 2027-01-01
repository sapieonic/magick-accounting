locals {
  database_name = "accounting"
  dedicated     = !contains(["M0", "FLEX"], var.atlas_tier)
}

resource "mongodbatlas_project" "this" {
  name   = local.name
  org_id = var.atlas_org_id
}

resource "mongodbatlas_advanced_cluster" "this" {
  project_id   = mongodbatlas_project.this.id
  name         = local.name
  cluster_type = "REPLICASET"

  # Flex has daily backups that can't be turned off; M0 has none.
  backup_enabled                 = local.dedicated ? true : null
  termination_protection_enabled = var.atlas_tier == "M0" ? null : var.protect_data

  replication_specs = [{
    region_configs = [{
      provider_name         = local.dedicated ? "AWS" : var.atlas_tier == "M0" ? "TENANT" : "FLEX"
      backing_provider_name = local.dedicated ? null : "AWS"
      region_name           = var.atlas_region
      priority              = 7
      electable_specs = var.atlas_tier == "FLEX" ? null : {
        instance_size = var.atlas_tier
        node_count    = local.dedicated ? 3 : null
      }
    }]
  }]
}

resource "mongodbatlas_project_ip_access_list" "this" {
  for_each = var.atlas_allowed_cidrs

  project_id = mongodbatlas_project.this.id
  cidr_block = each.value
  comment    = "App servers"
}

resource "random_password" "database" {
  length  = 40
  special = false # goes into a URL
}

resource "mongodbatlas_database_user" "app" {
  project_id         = mongodbatlas_project.this.id
  auth_database_name = "admin"
  username           = "app"
  password           = random_password.database.result

  roles {
    role_name     = "readWrite"
    database_name = local.database_name
  }
}

locals {
  mongodb_uri = format(
    "mongodb+srv://%s:%s@%s/%s?retryWrites=true&w=majority",
    mongodbatlas_database_user.app.username,
    random_password.database.result,
    trimprefix(mongodbatlas_advanced_cluster.this.connection_strings.standard_srv, "mongodb+srv://"),
    local.database_name,
  )
}
