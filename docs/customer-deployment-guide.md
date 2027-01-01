# Deploying the app for a customer

A walkthrough for the first customer, and every one after. It is written so that our own live app isn't touched until you choose to update it.

For changes, removals and error messages later on, see the reference in [`infra/terraform/README.md`](../infra/terraform/README.md).

## Why our own app is safe

Our live app deploys from the `main` branch. Customers deploy from a separate `release` branch, each into their own accounts:

| | Our app | A customer |
|---|---|---|
| Git branch | `main` | `release` |
| Vercel project | existing one | new one |
| Database, receipts bucket, Google sign-in | existing ones | new ones |
| Settings and logo | in our Vercel project | in the customer's folder |

Terraform only changes things it created itself. It has never been told about our app, so it can't change or delete it.

These are the ways you could still affect our app by hand:

| Don't | Because |
|---|---|
| Merge to `main` before you're ready | It deploys our app straight away. Part 5 covers when to do it. |
| Connect our Telegram bot in a customer's app | A bot can only serve one app. Ours would stop receiving messages. |
| Use our app's address as a customer's `domain` | It belongs to our project. Always use a new one. |
| Use `magick` as a customer id | That gives the project the same name as ours, so creating it fails. |
| Run `import` on anything belonging to our app | Terraform would then manage it, and could delete it. |
| Run `npx serverless deploy` or the `migrate:*` scripts for a new customer | They are for our app, and a new customer doesn't need them. |

Two smaller effects to expect: pushing `release` also makes a *preview* of our app in Vercel, which you can ignore, and customers' builds share our Vercel team's build queue.

## Part 1: One-time setup

Skip this for later customers, except the credentials in step 5.

### 1. Accounts

| Service | What you need |
|---|---|
| Vercel | The team our app is in, on a paid plan, and an access token for it |
| MongoDB Atlas | An organization with billing, and an organization API key with the **Organization Project Creator** role. Add your IP address to the key's access list. |
| AWS | A login that can create S3 buckets and IAM users |
| Google Cloud | An organization, a billing account, and permission to create projects and link billing |

In Google Cloud, create a folder such as `Customers` and use that. Google often blocks service account keys (`iam.disableServiceAccountKeyCreation`), which the app needs. With a folder, you can allow them for customers only and leave the rest of the organization as it is.

### 2. Tools

Install [Terraform](https://developer.hashicorp.com/terraform/install) 1.11 or later, the [AWS CLI](https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html) and the [gcloud CLI](https://cloud.google.com/sdk/docs/install).

### 3. The release branch

Create it from the branch of pull request #39, **without merging the pull request**. That way customers get the new code while our app stays on what it runs today. (If #39 has been merged by now, use `origin/main` instead.)

```bash
git fetch origin
git switch --no-track -c release origin/claude-mgkvc/intelligent-volta-vi2qgh
git commit --allow-empty -m "chore: start the release branch"
git push -u origin release
```

Stay on `release` for the rest of this guide.

### 4. A folder for customers' settings

Keep it outside this repository, which is public. A private repository of its own works well.

```bash
mkdir -p ~/accounting-customers
cp infra/terraform/customers/_example/_shared.tfvars ~/accounting-customers/
```

Fill in `~/accounting-customers/_shared.tfvars`. Replace the `google_org_id` line with `google_folder_id = "..."`, using the folder from step 1.

### 5. Credentials

Set these in each new terminal. Don't save them in a file in this repository.

```bash
export VERCEL_API_TOKEN=...
export MONGODB_ATLAS_PUBLIC_KEY=... MONGODB_ATLAS_PRIVATE_KEY=...
export AWS_PROFILE=...
gcloud auth application-default login

export CUSTOMERS_DIR=~/accounting-customers
export TF_STATE_BUCKET=...            # a new, unused bucket name; the same one every time
```

AI receipt reading is off unless you set `databricks_base_url` in `_shared.tfvars` and `TF_VAR_databricks_token` here. It would use our Databricks workspace, so customers' receipts and their usage would go through it.

### 6. Terraform's record of what it created

```bash
cd infra/terraform
./customer.sh init-state
```

This creates the bucket named in `TF_STATE_BUCKET`. It will hold every customer's passwords, so limit who can read it.

## Part 2: Note what our app runs now

In Vercel, open our project and write down the commit of the current production deployment. You will compare it in Part 4.

## Part 3: Deploy a customer

Do this once with a **trial customer** before a real one. The setup has been tested against stand-ins, but not yet against real accounts. Use `trial` as the id, a spare subdomain, your own company email domain, and yourself as the admin. The steps are the same for a real customer.

### 1. Collect from the customer

- Their name as it should appear in the app
- The web address for the app, such as `accounts.acme.com`, and who manages its DNS
- Their email domain. Everyone with a Google account on it can sign in, so it can't be gmail.com or similar.
- The email address of their first admin, on that domain
- Their logo as a PNG: roughly square, and readable on both white and near-black

### 2. Fill in their settings

```bash
./customer.sh trial new
```

Edit `~/accounting-customers/trial/customer.tfvars`, and save the logo next to it as `logo.png`.

The id (`trial`) is 3 to 16 lowercase letters, digits or hyphens. It can't be changed later.

### 3. Check the plan

```bash
./customer.sh trial plan
```

Nothing is created yet. For a new customer the last line must read:

```
Plan: 32 to add, 0 to change, 0 to destroy.
```

**Stop if anything would be changed or destroyed.** A new customer only ever adds.

### 4. Create it

```bash
./customer.sh trial apply
```

Type `yes` to confirm. It waits for the database and the first build, then prints the values you need next. If it fails, see [When `apply` fails](../infra/terraform/README.md#when-apply-fails). Running it again is safe.

### 5. Point the domain at it

Add what `dns_records` shows wherever the domain's DNS is managed:

- For an address like `accounts.acme.com`: the `cname` record.
- For a bare domain like `acme.com`: the `bare_domain` A records instead.
- Any `ownership` records, if listed.

Only add records. Leave the existing ones for that domain alone, unless one is for this exact address.

### 6. Turn on Google sign-in

This is the one part that has to be done by hand.

1. Open the `enable_google_sign_in` link, choose **Google**, and enable it. Enter the customer-facing name and a support email, then save.
2. Open the `google_sign_in_audience` link. It must say **External** and **In production**. If it says Internal, people at the customer can't sign in, even though you can.

### 7. First sign-in

Have the admin from `customer.tfvars` sign in **before anyone else**. That creates the default categories, departments and currencies. They should then fill in their company details in **Settings**, under invoices.

If they want Telegram, they need a **new** bot, made with @BotFather. Don't reuse ours.

## Part 4: Check both apps

**The customer's app**

- [ ] The address opens over https, with the right name and logo
- [ ] The admin can sign in and sees the admin pages
- [ ] A second person on their email domain can sign in
- [ ] Someone on another email domain is refused
- [ ] An expense with a receipt can be saved, and the receipt opens again
- [ ] An invoice PDF shows their logo

**Our app**

- [ ] Production in Vercel still shows the commit you noted in Part 2
- [ ] You can sign in and see our expenses
- [ ] Our Telegram bot still answers `/help`

### Remove the trial

This also proves that removal works. First, in `~/accounting-customers/trial/customer.tfvars`, add:

```hcl
protect_data = false
```

Then:

```bash
./customer.sh trial apply
BUCKET="$(./customer.sh trial output -raw receipts_bucket)"
echo "$BUCKET"        # must start with trial-acct-
aws s3 rm "s3://$BUCKET/receipts/" --recursive
./customer.sh trial destroy
```

Before typing `yes`, check that everything listed belongs to `trial`. Afterwards, delete the DNS records you added. You can now deploy a real customer by repeating Part 3 with their details.

## Part 5: Updating our own app, when you choose

Nothing above needs this, but don't leave it too long: the longer `main` and `release` differ, the harder they are to combine.

1. In our Vercel project, look at `NEXT_PUBLIC_APP_NAME`. Page titles and Telegram messages will use it, so set it to the name you want to see, such as `Magick Accounting`.
2. Leave `BRAND_LOGO_KEY` and `NEXT_PUBLIC_RECEIPT_AUTOFILL` unset. Our logo and receipt reading then stay as they are.
3. Merge pull request #39 at a quiet time. Our app deploys within a few minutes.
4. Check our app as in Part 4. If something is wrong, use **Instant Rollback** in Vercel to go back at once.

From then on, work happens on `main` as usual, and customers only get it when you [ship a new version](../infra/terraform/README.md#ship-a-new-version).

Before making this repository private, read the note on private repositories in the [reference](../infra/terraform/README.md#one-time-setup). Vercel then refuses commits whose author isn't in the team. For our own app that means the automatic release commits on `main`, which are by a bot, and any merge by someone outside the team.
