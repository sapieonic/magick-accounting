#!/usr/bin/env bash
# Runs Terraform for one customer, with that customer's own state and settings.
#
#   ./customer.sh init-state                create or repair the bucket that holds all state
#   ./customer.sh <slug> new                start a customer's folder from the example
#   ./customer.sh <slug> plan|apply|destroy [terraform options]
#   ./customer.sh <slug> output [terraform options]
#   ./customer.sh <slug> show|state|untaint|force-unlock|import ...   for repairs
#
# TF_STATE_BUCKET  bucket for Terraform state (required)
# TF_STATE_REGION  its region (default: ap-south-1)
# CUSTOMERS_DIR    where customers' folders live (default: ./customers)
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
state_region="${TF_STATE_REGION:-ap-south-1}"

die() { echo "customer.sh: $*" >&2; exit 1; }
usage() { sed -n '2,13s/^# \{0,1\}//p' "${BASH_SOURCE[0]}"; exit "${1:-1}"; }

[[ $# -gt 0 ]] || usage
[[ "$1" != "-h" && "$1" != "--help" ]] || usage 0

customers="${CUSTOMERS_DIR:-$here/customers}"

need_state_bucket() { [[ -n "${TF_STATE_BUCKET:-}" ]] || die "set TF_STATE_BUCKET to the bucket that holds Terraform state."; }

# State contains every customer's credentials: private, encrypted and versioned.
init_state() {
  need_state_bucket
  # Skipped if a previous run got this far, so a re-run still secures the bucket.
  if ! aws s3api head-bucket --bucket "$TF_STATE_BUCKET" --region "$state_region" >/dev/null 2>&1; then
    local create=(aws s3api create-bucket --bucket "$TF_STATE_BUCKET" --region "$state_region")
    # us-east-1 is the one region that must not be named as a location.
    [[ "$state_region" == "us-east-1" ]] || create+=(--create-bucket-configuration "LocationConstraint=$state_region")
    "${create[@]}" >/dev/null
  fi
  aws s3api put-public-access-block --bucket "$TF_STATE_BUCKET" --region "$state_region" \
    --public-access-block-configuration BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true
  aws s3api put-bucket-versioning --bucket "$TF_STATE_BUCKET" --region "$state_region" \
    --versioning-configuration Status=Enabled
  echo "$TF_STATE_BUCKET is ready in $state_region."
}

if [[ "$1" == "init-state" ]]; then
  init_state
  exit
fi

[[ $# -ge 2 ]] || usage
slug="$1"
command="$2"
shift 2

[[ "$slug" =~ ^[a-z][a-z0-9-]{1,14}[a-z0-9]$ ]] ||
  die "'$slug' isn't a valid customer id: 3-16 lowercase letters, digits or hyphens, starting with a letter."
[[ -d "$customers" ]] || die "no such folder: $customers"
customers="$(cd "$customers" && pwd)"
dir="$customers/$slug"

if [[ "$command" == "new" ]]; then
  [[ ! -e "$dir" ]] || die "$dir already exists."
  mkdir "$dir"
  cp "$here/customers/_example/customer.tfvars" "$dir/"
  echo "Created $dir. Fill in customer.tfvars and add the customer's logo.png."
  exit
fi

vars=()
case "$command" in
  plan | apply | destroy | import)
    [[ -f "$dir/customer.tfvars" ]] || die "$dir/customer.tfvars is missing. Start with: ./customer.sh $slug new"
    [[ -f "$customers/_shared.tfvars" ]] || die "$customers/_shared.tfvars is missing. Copy customers/_example/_shared.tfvars there."
    # The slug comes last so that no file can point this state at another customer.
    vars=(-var-file="$customers/_shared.tfvars" -var-file="$dir/customer.tfvars" -var "customer_dir=$dir" -var "slug=$slug")
    ;;
  output | show | state | untaint | force-unlock) ;;
  *) die "unknown command '$command' (see ./customer.sh --help)." ;;
esac

need_state_bucket

# A working folder per customer, so switching never reuses another one's state.
export TF_DATA_DIR="$here/.terraform/customers/$slug"
export TF_PLUGIN_CACHE_DIR="${TF_PLUGIN_CACHE_DIR:-$here/.terraform/plugins}"
mkdir -p "$TF_DATA_DIR" "$TF_PLUGIN_CACHE_DIR"

terraform -chdir="$here" init -input=false -reconfigure \
  -backend-config="bucket=$TF_STATE_BUCKET" \
  -backend-config="region=$state_region" \
  -backend-config="key=customers/$slug/terraform.tfstate" >&2

exec terraform -chdir="$here" "$command" ${vars[@]+"${vars[@]}"} "$@"
