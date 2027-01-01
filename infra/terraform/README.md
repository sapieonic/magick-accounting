# Customer deployments

Each customer gets their own copy of the app: their own database, receipts bucket, Google sign-in, domain, name and logo. Nothing is shared between customers, and each has their own Terraform state.

| Where | What Terraform creates |
|---|---|
| Vercel | Project on the release branch, settings, domain, first deployment |
| MongoDB Atlas | Project, cluster, database user |
| AWS | Private receipts bucket, and an access key that only reaches that bucket |
| Google / Firebase | Project, web app, Firebase Authentication, service account with no roles |

## Add a customer

```bash
cd infra/terraform
./customer.sh acme new      # creates customers/acme/ from the example
```

1. Fill in `customers/acme/customer.tfvars` and add the customer's `logo.png` (a transparent background works best). A square `icon.png` for the browser tab is optional.
2. Create everything:

   ```bash
   ./customer.sh acme plan
   ./customer.sh acme apply
   ```

3. Add the records from the `dns_records` output to the domain's DNS, unless Vercel manages it.
4. Open the `enable_google_sign_in` link and turn on **Google**. Terraform can't do this: it needs an OAuth client, which the Firebase console creates.
5. Check the deployment succeeded in Vercel. Terraform starts it, but don't rely on `apply` to report a failed build.
6. Have the master admin sign in first. That creates the default categories, departments and currencies. They should then fill in the invoice settings, and connect a Telegram bot if they want one (one bot per customer).

The id (`acme`) is part of resource names, so don't change it later. New customers need none of the `migrate:*` scripts.

## One-time setup

**Tools:** Terraform 1.11 or later and the AWS CLI.

**Accounts**
- Vercel: a team, with Vercel's GitHub app installed on the repository.
- MongoDB Atlas: an organization with billing, and an API key that can create projects.
- Google Cloud: an organization or folder, and a billing account. Terraform can only set up Firebase Authentication in projects with billing.
- Google organizations often block service account keys by policy (`iam.disableServiceAccountKeyCreation`). The app needs one, so allow it for the folder these projects go in.

**Credentials**, from your shell and never from a file in this repository:

```bash
export VERCEL_API_TOKEN=...
export MONGODB_ATLAS_PUBLIC_KEY=... MONGODB_ATLAS_PRIVATE_KEY=...
export AWS_PROFILE=...
gcloud auth application-default login
export TF_VAR_databricks_token=...   # only with AI auto-fill
export TF_STATE_BUCKET=...           # any unused bucket name
```

**State and shared settings**

```bash
./customer.sh init-state
cp customers/_example/_shared.tfvars customers/_shared.tfvars   # then fill it in
```

**Release branch.** Customers run `release`, not `main`. It has to include the branding support, so create it from a `main` that does:

```bash
git fetch origin && git push origin origin/main:release
```

## Ship a new version

The same command moves `release` to the current `main` and deploys **every** customer on it. To try a version on one customer first, set `release_branch` in their `customer.tfvars` to another branch and apply.

Check the main README's deployment notes for migrations first. To run one against a customer:

```bash
MONGODB_URI="$(./infra/terraform/customer.sh acme output -raw mongodb_uri)" npm run migrate:expense-source
```

## Change or remove a customer

Edit their `customer.tfvars` or logo and run `apply`; the app redeploys if its settings changed. Moving from `FLEX` to `M10` upgrades the cluster; Atlas applies only that change, so run `apply` again for anything else.

To remove a customer, export what they need first. Then set `protect_data = false`, run `apply`, empty the receipts bucket, and run `destroy`. Without those steps the database, Google project and bucket refuse to be deleted.

## Good to know

- **Secrets are in the state.** It holds every customer's database password and keys. Limit who can read the state bucket.
- **Customer files aren't committed.** `customers/` is git-ignored because this repository is public. Keep the folder in a private repository and point `CUSTOMERS_DIR` at it. Losing it doesn't affect running customers, but you need it to change them.
- **The database accepts connections from any address**, because Vercel functions have no fixed ones by default. It is protected by TLS and a generated password. With Vercel static IPs, set `atlas_allowed_cidrs`.
- **AI auto-fill sends receipts to your Databricks workspace.** It is off unless you configure it; without it people fill in the form by hand.
- **India only.** The base currency is INR and invoices assume GST.
- **Regions** default to Mumbai. If Atlas has no Flex clusters there, `apply` fails on the cluster: set `atlas_region` or use `M10`.

## Test

```bash
terraform init -backend=false && terraform test
```

Runs offline against mocked providers, so it checks the configuration, not the real accounts.
