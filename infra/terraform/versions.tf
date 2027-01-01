terraform {
  required_version = ">= 1.11" # S3 state locking without DynamoDB

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.75"
    }
    google-beta = {
      source  = "hashicorp/google-beta"
      version = "~> 8.12"
    }
    mongodbatlas = {
      source  = "mongodb/mongodbatlas"
      version = "~> 2.23"
    }
    random = {
      source  = "hashicorp/random"
      version = "~> 3.9"
    }
    vercel = {
      source  = "vercel/vercel"
      version = "~> 5.34"
    }
  }

  # Bucket, region and a per-customer key are supplied by customer.sh.
  backend "s3" {
    encrypt      = true
    use_lockfile = true
  }
}

# Credentials come from the environment; see README.md.

provider "aws" {
  region = var.aws_region

  default_tags {
    tags = {
      Project   = "magick-accounting"
      Customer  = var.slug
      ManagedBy = "terraform"
    }
  }
}

provider "mongodbatlas" {}

provider "vercel" {
  team = var.vercel_team_id
}

# Firebase's APIs bill quota to the customer's own project, which only works
# once that project exists: the aliased provider creates it and enables its APIs.
provider "google-beta" {
  user_project_override = true
}

provider "google-beta" {
  alias                 = "no_user_project_override"
  user_project_override = false
}
