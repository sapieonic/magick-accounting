#!/usr/bin/env bash
# Tests customer.sh with stand-ins for terraform and aws, so it touches nothing real.
set -euo pipefail

script="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)/customer.sh"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/bin" "$tmp/my customers"

cat >"$tmp/bin/terraform" <<'STUB'
#!/usr/bin/env bash
echo "terraform $*" >>"$LOG"
STUB
cat >"$tmp/bin/aws" <<'STUB'
#!/usr/bin/env bash
echo "aws $*" >>"$LOG"
[[ "$2" != "head-bucket" || -n "${BUCKET_EXISTS:-}" ]]
STUB
chmod +x "$tmp/bin/"*
export PATH="$tmp/bin:$PATH" LOG="$tmp/log" CUSTOMERS_DIR="$tmp/my customers" TF_STATE_BUCKET=state
export TF_PLUGIN_CACHE_DIR="$tmp/plugins"

failures=0
run() { : >"$LOG"; status=0; output="$("$script" "$@" 2>&1)" || status=$?; }
check() { # check <name> <condition...>
  local name="$1"; shift
  if "$@"; then echo "ok   $name"; else echo "FAIL $name"; echo "$output"; cat "$LOG"; failures=$((failures + 1)); fi
}
ok() { [[ $status -eq 0 ]]; }
refused() { [[ $status -ne 0 && ! -s "$LOG" && "$output" == *"$1"* ]]; }
ran() { grep -qF -- "$1" "$LOG"; }
not_ran() { ! ran "$1"; }

run ../evil plan;  check "refuses an id that isn't one" refused "isn't a valid customer id"
run acme plan;     check "refuses a customer that doesn't exist" refused "customer.tfvars is missing"
run acme new;      check "starts a customer's folder" test -f "$CUSTOMERS_DIR/acme/customer.tfvars"
run acme new;      check "doesn't overwrite a customer" refused "already exists"
run acme plan;     check "needs the shared settings" refused "_shared.tfvars is missing"
touch "$CUSTOMERS_DIR/_shared.tfvars"
run acme frobnicate; check "refuses unknown commands" refused "unknown command"
TF_STATE_BUCKET='' run acme plan; check "needs a state bucket" refused "set TF_STATE_BUCKET"

run acme plan -out=x
check "plans" ok
check "uses the customer's own state" ran "-backend-config=key=customers/acme/terraform.tfstate"
# Last, so the customer's file can't name another customer.
check "sets the id after every file" ran "-var customer_dir=$CUSTOMERS_DIR/acme -var slug=acme -out=x"

run acme untaint google_project.this
check "passes repairs through" ran "untaint google_project.this"
check "without variables, which they don't take" not_ran "-var"
run acme import a b
check "imports with the customer's settings" ran "slug=acme a b"

run init-state
check "creates the state bucket" ran "create-bucket"
check "blocks public access to it" ran "put-public-access-block"
BUCKET_EXISTS=1 run init-state
check "doesn't create it twice" not_ran "create-bucket"
check "still secures it on a re-run" ran "put-bucket-versioning"

[[ $failures -eq 0 ]] || { echo "$failures failed"; exit 1; }
