# Customer deployments

Each customer gets their own copy of the app: their own database, receipts bucket, Google sign-in, domain, name and logo. Nothing is shared between customers, and each has their own Terraform state.

**First time?** Follow the [step-by-step guide](../../docs/customer-deployment-guide.md), which also covers keeping our own app untouched. This page is the reference.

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

1. Fill in `customers/acme/customer.tfvars` and add two PNGs from the customer:
   - `logo.png`: roughly square, because it is shown in a small square next to the name. A wide logo shrinks to a sliver. It also has to be readable on **both** light and dark: the sign-in page is always dark on desktop, and PDFs are white. A dark logo on a transparent background disappears there, so give it a light background.
   - `icon.png` (optional): square, for the browser tab. The logo is used without it.
2. Create everything:

   ```bash
   ./customer.sh acme plan
   ./customer.sh acme apply
   ```

   This waits for the first build and fails if the build does.

3. Add what the `dns_records` output lists to the domain's DNS, unless Vercel manages it: the CNAME, or the A records for a bare domain such as `acme.com`, plus any ownership records.
4. Set up Google sign-in, which Terraform can't do because it needs an OAuth client that the Firebase console creates:
   - Open the `enable_google_sign_in` link and turn on **Google**. People see the public name and support email you enter here.
   - Open the `google_sign_in_audience` link and check that the audience is **External** and published (**In production**). With **Internal**, your own test sign-in works but everyone at the customer gets "org_internal" errors, because the project belongs to your Google organization.
5. Have the master admin sign in first. That creates the default categories, departments and currencies. They should then fill in the invoice settings, and connect a Telegram bot if they want one (one bot per customer).

The id (`acme`) is part of resource names, so don't change it later. New customers need none of the `migrate:*` scripts.

## One-time setup

**Tools:** Terraform 1.11 or later, the AWS CLI and the gcloud CLI.

**Accounts**
- Vercel: a paid team, with Vercel's GitHub app installed on the repository. Vercel allows 150 projects per repository on Pro.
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

`init-state` is safe to run again if it fails halfway. Regions and other shared settings apply to every customer, existing ones included: moving a region there would replace their data, so override it in one customer's file instead.

**Release branch.** Customers run `release`, not `main`. It has to include the branding support, so create it from a `main` that does:

```bash
git fetch origin && git switch -c release origin/main
git commit --allow-empty -m "chore: start the release branch" && git push -u origin release
```

The extra commit is there because of the rule below.

**If the repository is private**, Vercel only deploys commits whose author is a member of the Vercel team. The newest commit on `main` is usually by `semantic-release-bot`, so pushing `main` straight to `release` would be refused. The commands here always put a commit of yours on top. Use the email address of your Vercel account.

## Ship a new version

```bash
git fetch origin && git switch release && git pull
git merge --no-ff origin/main && git push
```

This deploys **every** customer on `release`. To try a version on one customer first, set `release_branch` in their `customer.tfvars` to another branch and apply.

Check the main README's deployment notes for migrations first. To run one against a customer:

```bash
MONGODB_URI="$(./infra/terraform/customer.sh acme output -raw mongodb_uri)" npm run migrate:expense-source
```

If a version is bad, use **Instant Rollback** on each affected project in Vercel. Afterwards Vercel stops putting new deployments live on that project until you undo the rollback there, so do that when you ship the fix. A rollback doesn't undo database changes.

## Change a customer

Edit their `customer.tfvars` or logo and run `apply`. The app is rebuilt whenever its settings change. Some things don't follow from an edit:

- **`email_domain`** is only read on the very first sign-in. After that, admins manage domains in the app.
- **`master_admin_email`** only applies to someone signing in for the first time. It doesn't promote or demote anyone.
- **`domain`**: redo the DNS step, and have an admin reconnect the Telegram bot in Settings, or the bot stops answering.
- **`atlas_tier`**: moving from `FLEX` to `M10` upgrades the cluster and rebuilds the app. Atlas applies only the upgrade, so run `apply` a second time for the rest. The first run can end with an "inconsistent result" error about `termination_protection_enabled`; the second run puts that right.

## Remove a customer

Export what they need first. Then set `protect_data = false` and run `apply` (this also rebuilds the app), empty the receipts bucket, and run `destroy`. Without those steps the database, Google project and bucket refuse to be deleted.

## When `apply` fails

Fix the cause and run `apply` again; it continues where it stopped. The exceptions:

- **"Error setting billing account" or a billing quota error.** Google limits how many projects one billing account can have; ask Google to raise it. The half-made project is then marked for replacement but protected from deletion, so clear the mark before applying again:

  ```bash
  ./customer.sh acme untaint google_project.this
  ```

- **"Inconsistent result" about `meta["settings"]`.** Vercel reused an older build of the same commit, so the new settings aren't live. Choose **Redeploy** on the latest deployment in Vercel, without the build cache, then apply again.
- **"Error acquiring the state lock"** after an interrupted run. Make sure nobody else is applying, then run `./customer.sh acme force-unlock <id>` with the id from the message.
- **Something already exists** that Terraform doesn't know about, usually after a timeout: `./customer.sh acme import <address> <id>`.

Set up new customers one at a time: runs share a folder of downloaded providers.

## Good to know

- **Secrets are in the state.** It holds every customer's database password and keys. Limit who can read the state bucket.
- **Customer files aren't committed.** `customers/` is git-ignored so that customers' names don't end up in a repository that is public. Keep the folder in a private repository and point `CUSTOMERS_DIR` at it. Losing it doesn't affect running customers, but you need it to change them.
- **The database accepts connections from any address**, because Vercel functions have no fixed ones by default. It is protected by TLS and a generated password. With Vercel static IPs, set `atlas_allowed_cidrs`.
- **AI auto-fill sends receipts to your Databricks workspace.** It is off unless you configure it. Without it the app doesn't offer to read receipts: people attach them and fill in the form by hand.
- **India only.** The base currency is INR and invoices assume GST.
- **Regions** default to Mumbai. If Atlas has no Flex clusters there, `apply` fails on the cluster: set `atlas_region` or use `M10`.

## Test

```bash
terraform init -backend=false && terraform test
./tests/customer_sh_test.sh
```

Both run offline against stand-ins, so they check the configuration, not the real accounts. Before the first real customer, take a throwaway one through create, logo change and removal.

After changing a provider version, record its checksums for everyone: `terraform providers lock -platform=darwin_arm64 -platform=linux_amd64`.
