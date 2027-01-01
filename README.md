# Magick Accounting

Expense management application built for small organizations. Track expenses across departments, manage categories, upload receipts, and control access through email domain whitelisting.

Single-tenant by design — one organization per deployment.

## Tech Stack

| Layer          | Technology                          |
|----------------|-------------------------------------|
| Framework      | Next.js 15 (App Router)             |
| Language       | TypeScript                          |
| Database       | MongoDB (Mongoose ODM)              |
| Authentication | Firebase Auth (Google sign-in)      |
| File Storage   | AWS S3 (presigned URLs)             |
| Styling        | Tailwind CSS, "Ledger" design system (`docs/design/ledger.md`) |
| Fonts          | Geist, Geist Mono                   |
| Icons          | Lucide React                        |
| Testing        | Vitest, Testing Library             |

## Features

### Expense Management
- Create, view, edit, and delete expenses
- Attach receipt files (JPEG, PNG, WebP, PDF up to 10MB)
- Assign expenses to departments and categories
- Search and filter by department, category, or keyword
- Each expense shows where it was added: a Telegram logo for ones saved through the bot, a portal mark for ones added in the app (in the list and the expense's details)
- Responsive table view (desktop) and card view (mobile)

### Expense Approvals
- Expenses added by people with the **User** role are submitted for approval; admins' own entries are approved as they're added
- Only approved expenses count in totals (overview, Expenses summary, trips, spend by person). Expenses awaiting approval or rejected stay visible in lists, marked with their status, and the totals say how much is waiting
- Admins review in **Approvals** (`/dashboard/approvals`): the queue shows what's waiting and for how long, the nav shows a count, and an expense can be approved, or rejected with a reason the submitter sees. Several can be approved or rejected at once, and keyboard shortcuts (J/K, A, R, X, ? for the list) can be switched off in the shortcuts dialog. Each decision can be undone for a few seconds
- Admins can't approve or reject their own expenses; another admin has to
- An admin can **move an approved or rejected expense back to review** to correct a decision, unless assets are registered against it
- A submitter fixes a rejected expense and saves it, or resubmits it as is with a note; changing the title, description, amount, GST, date, currency, category, department, payment or receipt of an approved expense sends it back for approval too (moving it into a trip doesn't)
- Approved expenses are part of the books: **only the Master Admin can delete them** (expenses from before approvals count as approved). While an expense is awaiting approval or rejected, its submitter or any admin can delete it
- Every step is kept in the expense's approval history, and submitters with a linked Telegram account get a message when their expense is approved, rejected or moved back to review
- CSV export with **All statuses** selected exports approved expenses only; pick a Status to export those instead

### Add Expenses from Telegram
- An admin connects the organization's Telegram bot once in **Settings → Telegram bot** (bot token from [@BotFather](https://t.me/BotFather) plus the app's public https URL). See [Set up the Telegram bot](#7-set-up-the-telegram-bot-optional)
- Each person links their own Telegram account from **Profile** (the user block at the foot of the sidebar rail; on phones, in the **More** drawer): the one-time link expires after 15 minutes, and the bot asks them to confirm which account they're linking
- Send the bot a receipt photo, an invoice/receipt file (PDF, JPEG, PNG, WebP up to 10MB) or a forwarded message; AI reads it into a draft
- The bot asks for anything missing (amount, category, department), lets you switch who paid (you or the company), and saves the expense once you tap **Save** (**Submit for approval** for the User role, whose expenses wait for an admin like ones added in the app), with the file attached as its receipt. Reply to the expense card with a number to correct the amount; other details can be edited in the app after saving
- Expenses left unfinished for 7 days, or when someone unlinks, are discarded along with their uploaded receipt
- Commands: `/help`, `/cancel` (discard the expense you're adding), `/unlink`. Only private chats are accepted

### Business Trips
- Group a trip's flights, trains, stays, food and client meetings under one trip (name, destinations, dates, travelers, purpose, optional budget)
- Tag each trip expense with a travel type; picking one pre-fills the category, and AI auto-fill suggests it
- Add expenses from the trip page, pick a trip on the expense form (it suggests one from the date), or add existing unassigned expenses
- The Expenses list shows each trip as one expandable row (dates, expense count, travelers, status, receipts still missing, total and an *Open trip* link) that opens into its destinations, an *Add expense* button and a day-by-day timeline; the *Group trips* switch turns it into a flat list
- Trip page with spend by type, who paid and what is owed to each traveler from their pocket, and the timeline
- Bookings made before or after the trip dates are kept and shown before/after the trip
- Admins see every trip; others see trips they travel on or created, and only their own expenses inside them. Deleting a trip keeps its expenses

### Company Assets
- Create one or more company assets while recording their purchase expense
- Share the expense date, currency, GST, and receipt without duplicate entry
- Track asset tags, serial numbers, assignees, purpose, location, and status
- Allocate purchase value and recoverable GST per asset
- Estimate straight-line or written-down-value depreciation
- Preserve assignment history when assets move between people
- Convert an existing expense into one or more assets without re-entering the purchase
- Close assignments and freeze depreciation when an asset is retired, sold, lost, or disposed
- Reverse mistaken asset entries with an administrator-supplied reason and retained audit event

#### Asset accounting behavior

- The linked Expense is the source of truth for purchase date, currency, invoice total, GST, and receipt.
- Acquisition currency becomes immutable after an asset is linked. The entry exchange rate is stored on the expense so later currency-rate edits do not rewrite historical values.
- Each asset stores its allocated invoice amount, allocated GST, recoverable GST, and capitalized cost (`allocated amount - recoverable GST`).
- Depreciation shown by the register is an estimate calculated using elapsed days on a 365.25-day year. It supports straight-line and written-down-value methods and stops on the effective terminal lifecycle date.
- These estimates do not post accounting journal entries or lock fiscal periods. Confirm the selected method and percentage with the organization’s accountant before treating the register as statutory books.
- Regular assignees can see operational asset details. Purchase financials, depreciation values, receipts, prior-custodian data, and audit events are restricted to administrators or the source-expense owner as applicable.
- Linked expense/asset creation uses MongoDB transactions on replica-set deployments and batch-scoped compensating cleanup for local standalone development. Asset edits and reversals require replica-set transactions so assignment and audit history cannot be partially written.

### Departments
- Organize expenses by department
- Default "General" department created on first run
- Create additional departments as needed
- Protected deletion — departments with expenses cannot be removed

### Categories
- 13 default categories seeded automatically (Office Supplies, Travel, Software & Subscriptions, etc.)
- Add custom categories at any time
- Default categories are protected from deletion

### Multi-Currency Support
- Primary currency is **INR** (Indian Rupee), seeded on first run
- Admins can add additional currencies (USD, EUR, GBP, etc.) from Settings
- Exchange rates are manually entered (e.g. "1 USD = 83.50 INR")
- Each expense records which currency it was entered in
- Amounts are automatically converted to INR using the exchange rate at time of entry
- Dashboard totals are always shown in INR
- Non-INR expenses show the original amount with an INR equivalent below
- Updating an exchange rate only affects future expenses — existing expenses keep their original conversion

### Access Control
- **Domain whitelisting** — only users with approved email domains can sign in (e.g. `@magickvoice.com`)
- **Three roles:**
  - **Master Admin** — full access, can promote/demote other users; the only role that can delete an approved expense
  - **Admin** — can manage departments, categories, domains, and view all expenses; approves or rejects other people's expenses and can move a decided one back to review
  - **User** — can manage their own expenses, which wait for an admin's approval; resubmits a rejected expense after fixing it, and can delete their own only until it's approved
- Admins can add or remove allowed email domains from the Settings page

### Dashboard
- Overview: total spend, month to date, pocket share and average expense in one totals band
- Monthly spend bars, ranked categories and departments (each links to the filtered expense list)
- Company vs pocket split and pocket spend by person (admins)
- Your latest entries, with quick navigation to every section from the side rail (bottom tab bar on phones)

## Prerequisites

- **Node.js** 18+
- **MongoDB** instance (Atlas or local)
- **Firebase** project with Google sign-in enabled
- **AWS** account with S3 access (for receipt uploads)

## Setup

### 1. Clone and install

```bash
git clone <repository-url>
cd magick-accounting
npm install
```

### 2. Configure environment variables

```bash
cp .env.example .env.local
```

Fill in your `.env.local`:

```env
# MongoDB
MONGODB_URI=mongodb+srv://<user>:<password>@<cluster>.mongodb.net/magick-accounting?retryWrites=true&w=majority

# Firebase Client (from Firebase Console > Project Settings > General)
NEXT_PUBLIC_FIREBASE_API_KEY=
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=
NEXT_PUBLIC_FIREBASE_PROJECT_ID=
NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET=
NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=
NEXT_PUBLIC_FIREBASE_APP_ID=

# Firebase Admin (from Firebase Console > Project Settings > Service Accounts > Generate New Private Key)
FIREBASE_PROJECT_ID=
FIREBASE_CLIENT_EMAIL=
FIREBASE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n"

# AWS S3
AWS_ACCESS_KEY_ID=
AWS_SECRET_ACCESS_KEY=
AWS_REGION=us-east-1
S3_BUCKET_NAME=magick-accounting-receipts

# Application
MASTER_ADMIN_EMAIL=admin@magickvoice.com
NEXT_PUBLIC_APP_NAME=Magick Accounting   # page titles and Telegram messages
# NEXT_PUBLIC_RECEIPT_AUTOFILL=off        # without DATABRICKS_TOKEN: stop offering to read receipts
NEXT_PUBLIC_BRAND_NAME=MagickVoice       # name next to the logo
```

### 3. Set up Firebase

1. Go to [Firebase Console](https://console.firebase.google.com/) and create a project (or use an existing one)
2. Enable **Authentication** > **Sign-in method** > **Google**
3. Add your domain to **Authentication** > **Settings** > **Authorized domains**
4. Copy the web app config values into the `NEXT_PUBLIC_FIREBASE_*` variables
5. Go to **Project Settings** > **Service Accounts** > **Generate new private key** and copy the values into the `FIREBASE_*` variables

### 4. Set up S3 bucket

Option A — using the included Serverless config:

```bash
npx serverless deploy --stage prod
```

Option B — create the bucket manually in the AWS Console with:
- Private access (block all public access)
- CORS configured for GET and PUT from your domain
- Server-side encryption (AES256)

Update `S3_BUCKET_NAME` in `.env.local` to match your bucket name.

### 5. Run the application

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

### 6. First sign-in

1. Sign in with the Google account matching your `MASTER_ADMIN_EMAIL` (do this first: the defaults are created on the master admin's first sign-in, and only the master admin can run the seed)
2. The application automatically seeds:
   - Default expense categories
   - Default "General" department
   - INR as the base currency
   - Your email domain as the first allowed domain
3. You are assigned the **Master Admin** role

### 7. Set up the Telegram bot (optional)

People can add expenses by sending receipts to a Telegram bot ([what it does](#add-expenses-from-telegram)). Each deployment uses its own bot, which an admin connects once in the app. No environment variables are needed, because the bot token is stored in the database.

**Before you start**
- The app must be reachable at a public **https** URL. Telegram delivers messages to `<App URL>/api/telegram/webhook` and can't reach `localhost` or plain http. For local development, see [Trying it locally](#trying-it-locally).
- S3 must be configured, because the receipts people send are stored there like any other upload.
- `DATABRICKS_TOKEN` is recommended. Without it the bot still works, but people type the details themselves instead of having them read from the receipt.
- The hosting platform must allow the webhook request to run for up to 60 seconds, since reading a receipt can take a while. On Vercel, the route sets `maxDuration = 60`.

**1. Create the bot in Telegram**
1. Open [@BotFather](https://t.me/BotFather) and send `/newbot`.
2. Pick a display name, e.g. *Magick Expenses*, and a username ending in `bot`, e.g. `magick_expenses_bot`.
3. Copy the token BotFather replies with. It looks like `123456789:AAH4sJ…`. Keep it secret: anyone with it can control the bot.
4. Optionally, give the bot a description (`/setdescription`) and a profile picture (`/setuserpic`). You don't need to set up commands, because the app registers `/help`, `/cancel` and `/unlink` itself.

**2. Connect it in Magick Accounting** (admin)
1. Go to **Settings → Telegram bot**.
2. Paste the token into **Bot token**.
3. Check **App URL**. It defaults to the address you're browsing from, so change it if people reach the app at a different public address.
4. Click **Connect bot**.

The app then checks the token with Telegram, registers the webhook under a fresh secret, and shows **Connected to @your_bot**. From then on, the section shows how many people have linked and warns you if Telegram can't deliver messages.

**3. Each person links their Telegram account**
1. Open **Profile** from your name at the foot of the sidebar (on phones: **More**, then your name), or press ⌘K and type *Profile*.
2. Click **Link Telegram**, then **Open Telegram**.
3. Tap **Start** in the chat with the bot, then **✅ Yes, link it**. The bot names the app account being linked, so check that it's yours.
4. The profile page switches to *Linked to @username*.

Each link works once and expires after 15 minutes. A Telegram account can be linked to only one app user. To disconnect, use **Unlink** on the profile page or send `/unlink` to the bot.

**4. Send an expense**

Send the bot one of:
- a photo of a receipt
- a PDF, JPEG, PNG or WebP file (max 10MB)
- a forwarded payment or booking message

The bot reads it, asks for anything missing (amount, category, department), and saves it when you tap **✅ Save expense**. For people with the User role the button reads **📨 Submit for approval**: the expense is saved as awaiting approval, the same as one added in the app. The file is attached as the receipt. The bot only works in private chats, never in groups.

#### Trying it locally

1. Expose the dev server with a tunnel, e.g. `ngrok http 3000`.
2. Open the app through the tunnel's `https://…` address, so **App URL** defaults to it, and connect the bot.
3. When the tunnel address changes, click **Reconnect** in Settings and enter the new address. Leave the token field empty to keep the stored one.

A bot can deliver to only one webhook at a time. Connecting a bot from a dev or staging app moves it away from production, so **create a separate bot for each environment**.

#### Managing the connection

| Situation | What to do |
|-----------|------------|
| The app moved to a new domain | **Reconnect** with the new App URL. Leave the token empty to keep the stored one. |
| You want to use a different bot | **Reconnect** and paste the new token. The old bot stops receiving messages. People stay linked, but must open the new bot's chat. |
| You want to turn it off | **Disconnect**. The bot stops accepting expenses. People stay linked, and it works again as soon as a bot is reconnected. |
| The token leaked | In @BotFather, send `/revoke` for the bot, then **Reconnect** with the new token. |

#### Troubleshooting

| Symptom | Likely cause |
|---------|--------------|
| Connecting fails with *Telegram requires an https:// App URL* or *Telegram can't reach localhost* | Telegram needs a public https address; use your deployed URL or a tunnel. |
| Settings warns *Telegram is sending updates to a different URL* | The bot was connected from another environment, or its webhook was changed outside the app. Click **Reconnect**. |
| Settings shows *Telegram couldn't deliver messages to this app* | The App URL isn't reachable from the internet, its TLS certificate isn't valid, or requests are timing out. The warning includes Telegram's own error message. |
| The bot replies *link your account* | That Telegram account isn't linked yet. Link it from **Profile**. |
| The bot says *Automatic reading isn't set up* | `DATABRICKS_TOKEN` is not set. The bot still works, but people type the details themselves. |
| The bot doesn't reply at all | Check that the bot is connected in Settings, then check the server logs for `/api/telegram/webhook`. |

## Project Structure

```
src/
├── app/
│   ├── page.tsx                          # Login page
│   ├── layout.tsx                        # Root layout (AuthProvider, ToastProvider)
│   ├── globals.css                       # Tailwind + custom styles
│   ├── dashboard/
│   │   ├── page.tsx                      # Overview / stats
│   │   ├── layout.tsx                    # Sidebar + header shell
│   │   ├── expenses/
│   │   │   ├── page.tsx                  # Expense list with search/filter
│   │   │   ├── new/page.tsx              # Create expense form
│   │   │   └── [id]/edit/page.tsx        # Edit expense form
│   │   ├── approvals/page.tsx            # Admin review queue: approve / reject, bulk, shortcuts
│   │   ├── trips/
│   │   │   ├── page.tsx                  # Trips: ongoing, upcoming, past
│   │   │   └── [id]/page.tsx             # Trip detail: totals, who paid, timeline
│   │   ├── assets/
│   │   │   ├── page.tsx                  # Company asset register
│   │   │   └── [id]/page.tsx             # Asset detail, assignment and depreciation
│   │   ├── departments/page.tsx          # Department management
│   │   ├── categories/page.tsx           # Category management
│   │   ├── profile/page.tsx              # Own profile + Telegram linking
│   │   └── admin/
│   │       ├── users/page.tsx            # User role management
│   │       └── settings/page.tsx         # Domains, currencies, Telegram bot, invoice defaults
│   └── api/
│       ├── auth/
│       │   ├── verify/route.ts           # Verify Firebase token + create user
│       │   └── me/route.ts              # Get current user
│       ├── expenses/
│       │   ├── route.ts                  # GET (list) / POST (create)
│       │   ├── [id]/route.ts            # GET / PUT / DELETE
│       │   ├── [id]/approval/route.ts   # POST approve / reject / reopen (admin), resubmit (submitter)
│       │   └── approvals/route.ts       # GET pending count / POST bulk approve or reject (admin)
│       ├── trips/
│       │   ├── route.ts                  # GET (list) / POST (create)
│       │   ├── [id]/route.ts            # GET (detail + summary) / PUT / DELETE
│       │   ├── [id]/expenses/route.ts   # PATCH (add / remove expenses)
│       │   └── [id]/candidates/route.ts # GET (unassigned expenses around the dates)
│       ├── assets/
│       │   ├── route.ts                 # GET asset register
│       │   └── [id]/route.ts            # GET / PUT / DELETE correction
│       ├── departments/
│       │   ├── route.ts                  # GET / POST
│       │   └── [id]/route.ts            # PUT / DELETE
│       ├── categories/
│       │   ├── route.ts                  # GET / POST
│       │   └── [id]/route.ts            # DELETE
│       ├── currencies/
│       │   ├── route.ts                  # GET / POST
│       │   └── [id]/route.ts            # PUT / DELETE
│       ├── users/
│       │   ├── route.ts                  # GET (admin: list all users)
│       │   └── [id]/role/route.ts       # PATCH (master admin: change role)
│       ├── domains/
│       │   ├── route.ts                  # GET / POST
│       │   └── [id]/route.ts            # DELETE
│       ├── telegram/
│       │   ├── settings/route.ts        # GET / PUT / DELETE (admin: bot connection)
│       │   ├── link/route.ts            # GET / POST / DELETE (own Telegram link)
│       │   └── webhook/route.ts         # POST (updates from Telegram, secret header)
│       ├── upload/route.ts               # POST (multipart upload, stored server-side) / GET (presigned download URL) / DELETE (unattached upload)
│       └── seed/route.ts                # POST (seed defaults)
├── lib/
│   ├── mongodb.ts                        # Mongoose connection (cached)
│   ├── firebase.ts                       # Firebase client SDK (lazy init)
│   ├── firebase-admin.ts                 # Firebase Admin SDK (lazy init)
│   ├── s3.ts                             # S3 presigned URL helpers
│   ├── auth.ts                           # Token verification + role guards
│   ├── api.ts                            # Client-side fetch wrapper with auth
│   ├── currency.ts                       # Currency formatting (Intl.NumberFormat)
│   ├── approval.ts                       # Approval statuses, labels, spend matchers, edit rules (client-safe)
│   ├── approval-server.ts                # Approval writes (conditional updates), pending count
│   ├── approval-notify.ts                # Telegram notices to submitters after a review
│   ├── trip.ts                           # Trip validation, travel types, day grouping (client-safe)
│   ├── trip-server.ts                    # Trip access rules
│   ├── trip-query.ts                     # Trip queries, summaries, grouped expense list
│   ├── receipt-extract.ts                # AI receipt/message reading (web auto-fill + Telegram)
│   ├── telegram.ts                       # Telegram Bot API client
│   ├── telegram-server.ts                # Bot connection, webhook bookkeeping, link codes
│   ├── telegram-bot.ts                   # Bot conversation: drafts, buttons, saving expenses
│   └── telegram-draft.ts                 # Draft cards and button payloads (pure)
├── models/
│   ├── User.ts                           # email, name, role, firebaseUid, telegram link
│   ├── Department.ts                     # name, description, isDefault
│   ├── Expense.ts                        # title, amount, currency, amountInBaseCurrency, receipt, trip, travelType, approval status + history
│   ├── Trip.ts                           # name, destinations, dates, travelers, department, budget
│   ├── Currency.ts                       # code, name, symbol, rateToBase, isBase
│   ├── Category.ts                       # name, isDefault + DEFAULT_CATEGORIES list
│   ├── AllowedDomain.ts                  # domain, addedBy
│   ├── TelegramSettings.ts               # bot token, username, webhook secret, app URL (singleton)
│   ├── TelegramDraft.ts                  # expense being added via Telegram, until saved
│   └── TelegramUpdate.ts                 # processed webhook updates (dedupe)
├── components/
│   ├── ui/                               # Ledger primitives: Button, PageHeader, Panel, StatBand, Field,
│   │                                     #   Badge/Chip, Avatar, CategoryGlyph, SplitBar, RankedBar, Modal, Toast, ...
│   ├── layout/                           # Side rail + drawer, top bar, mobile tab bar, nav config
│   ├── dashboard/overview/               # Overview panels
│   ├── expenses/                         # Ledger rows + detail panel, shared ExpenseForm, payment/trip fields, ApprovalBadge
│   ├── approvals/                        # Approve / reject / reopen / resubmit dialogs, bulk bar, shortcuts
│   ├── trips/                            # Trip clusters, timeline, trip form and pickers
│   ├── assets/                           # Asset rows, history, purchase section
│   ├── org/                              # Shared departments/categories list, user spend panels
│   ├── settings/                         # Settings sections incl. TelegramBotSettings
│   ├── profile/                          # TelegramLinkCard
│   └── invoice/                          # PDF documents + invoice builder UI
├── hooks/
│   ├── useApprovalActions.tsx            # Approve / reject (with Undo), reopen, resubmit for any expense list
│   ├── usePendingCommits.ts              # Deferred requests with an undo window (approvals, deletes)
│   ├── usePendingDeletes.ts              # Undoable deletes, built on usePendingCommits
│   └── ...                               # useMediaQuery, useDialogLayer, useStoredFlag, useTitle
└── contexts/
    ├── AuthContext.tsx                    # Auth state, sign-in/out, role helpers
    ├── ApprovalCountContext.tsx           # Pending-approval count for the nav (admins)
    └── ThemeContext.tsx                   # Light/dark theme
```

## API Reference

All API routes require a Firebase ID token in the `Authorization: Bearer <token>` header (except `/api/auth/verify` and `/api/telegram/webhook`, which Telegram authenticates with the webhook's secret token).

| Method   | Endpoint                  | Access       | Description                        |
|----------|---------------------------|--------------|------------------------------------|
| `POST`   | `/api/auth/verify`        | Public       | Verify token, create user if new   |
| `GET`    | `/api/auth/me`            | Authenticated| Get current user                   |
| `GET`    | `/api/expenses`           | Authenticated| List expenses (filtered by role; `limit` (max 10000) + `cursor` keyset paging; `groupTrips=true` pages by trip; `approval=pending\|approved\|rejected\|all`) |
| `POST`   | `/api/expenses`           | Authenticated| Create expense (a User's is submitted for approval) |
| `GET`    | `/api/expenses/:id`       | Authenticated| Get expense by ID, with its approval history |
| `PUT`    | `/api/expenses/:id`       | Authenticated| Update expense; optional `revision` (409 `stale` if it changed since) |
| `DELETE` | `/api/expenses/:id`       | Authenticated| Delete expense: approved ones Master Admin only (403 `approved_locked`); 409 `asset_linked` / `stale` |
| `POST`   | `/api/expenses/:id/approval` | Admin / Submitter | `approve`, `reject` (reason required) or `reopen` (admins, not their own expense); `resubmit` a rejection (its submitter). Body carries the `revision` the client saw |
| `GET`    | `/api/expenses/approvals` | Admin        | Pending count, amount and oldest wait |
| `POST`   | `/api/expenses/approvals` | Admin        | Approve or reject up to 100 expenses; reports which failed and why |
| `GET`    | `/api/trips`              | Authenticated| List visible trips with totals     |
| `POST`   | `/api/trips`              | Authenticated| Create trip                        |
| `GET`    | `/api/trips/:id`          | Traveler/Creator/Admin | Trip, summary and expenses |
| `PUT`    | `/api/trips/:id`          | Creator/Admin| Update trip                        |
| `DELETE` | `/api/trips/:id`          | Creator/Admin| Delete trip (expenses are kept)    |
| `PATCH`  | `/api/trips/:id/expenses` | Traveler/Creator/Admin | Add/remove expenses (users: own only) |
| `GET`    | `/api/trips/:id/candidates` | Traveler/Creator/Admin | Unassigned expenses around the trip |
| `GET`    | `/api/assets`             | Authenticated| List visible company assets        |
| `GET`    | `/api/assets/:id`         | Authenticated| Get asset and assignment history   |
| `PUT`    | `/api/assets/:id`         | Admin        | Update asset and assignment        |
| `DELETE` | `/api/assets/:id`         | Admin        | Reverse asset; JSON reason required|
| `GET`    | `/api/assets/corrections` | Admin        | List paginated asset reversals      |
| `GET`    | `/api/assets/corrections/:eventId` | Admin | View retained reversal snapshot |
| `POST`   | `/api/expenses/:id/assets`| Owner/Admin  | Create assets from existing expense|
| `GET`    | `/api/departments`        | Authenticated| List all departments               |
| `POST`   | `/api/departments`        | Authenticated| Create department                  |
| `PUT`    | `/api/departments/:id`    | Admin        | Update department                  |
| `DELETE` | `/api/departments/:id`    | Admin        | Delete department                  |
| `GET`    | `/api/categories`         | Authenticated| List all categories                |
| `POST`   | `/api/categories`         | Authenticated| Create category                    |
| `DELETE` | `/api/categories/:id`     | Admin        | Delete category                    |
| `GET`    | `/api/currencies`         | Authenticated| List all active currencies         |
| `POST`   | `/api/currencies`         | Admin        | Add currency with exchange rate    |
| `PUT`    | `/api/currencies/:id`     | Admin        | Update currency/exchange rate      |
| `DELETE` | `/api/currencies/:id`     | Admin        | Delete currency (if no expenses)   |
| `GET`    | `/api/users`              | Admin        | List all users                     |
| `PATCH`  | `/api/users/:id/role`     | Master Admin | Change user role                   |
| `GET`    | `/api/domains`            | Admin        | List allowed domains               |
| `POST`   | `/api/domains`            | Admin        | Add allowed domain                 |
| `DELETE` | `/api/domains/:id`        | Admin        | Remove allowed domain              |
| `POST`   | `/api/upload`             | Authenticated| Upload a receipt (multipart, stored in S3 server-side) |
| `GET`    | `/api/upload?key=...`     | Authenticated| Get presigned download URL         |
| `DELETE` | `/api/upload?key=...`     | Authenticated| Delete own upload not yet attached to an expense |
| `POST`   | `/api/seed`               | Master Admin | Seed default data (idempotent)     |
| `GET`    | `/api/telegram/settings`  | Admin        | Bot connection and webhook status  |
| `PUT`    | `/api/telegram/settings`  | Admin        | Connect/reconnect the bot (token, App URL) |
| `DELETE` | `/api/telegram/settings`  | Admin        | Disconnect the bot                 |
| `GET`    | `/api/telegram/link`      | Authenticated| Own Telegram link status           |
| `POST`   | `/api/telegram/link`      | Authenticated| Issue a one-time `t.me` link code  |
| `DELETE` | `/api/telegram/link`      | Authenticated| Unlink own Telegram account        |
| `POST`   | `/api/telegram/webhook`   | Telegram (secret header) | Bot updates from Telegram |

## Scripts

```bash
npm run dev       # Start development server
npm run build     # Production build (also type-checks)
npm run start     # Start production server
npm test          # Vitest (backend + UI suites)
npm run migrate:assets # Backfill asset allocation/index data before first asset-feature deploy
npm run migrate:expense-source # Record portal/Telegram source on older expenses where it can be told
npm run lint      # next lint; no ESLint config is committed, so this opens setup
```

## Development

### Gemini Code Review
This project uses an automated AI code review system powered by Gemini.

- **Automatic Reviews**: Gemini automatically reviews any Pull Request opened against the `main` branch.
- **Manual Trigger**: To request a fresh review at any time, comment `@gemini-cli /review` on your Pull Request.
- **Specific Instructions**: You can provide additional context to the reviewer, for example: `@gemini-cli /review focus on performance and security`.

## Deployment

### A deployment for a customer

Each organization gets its own deployment, with its own database, bucket, sign-in, domain, name and logo. The Terraform in [`infra/terraform`](infra/terraform/README.md) creates all of it from one small settings file and a logo. Start with the [step-by-step guide](docs/customer-deployment-guide.md).

### By hand

The app can be deployed to any platform that supports Next.js:

- **Vercel** — zero config, connect your repo
- **AWS** (EC2 / ECS / Lambda) — use `npm run build && npm run start`
- **Docker** — add a Dockerfile with `node:18-alpine`, build, and serve

Set all environment variables from `.env.example` in your deployment platform.

Expense approvals need no migration: expenses saved before approvals existed have no status and count as approved. The Expense model declares a new index for the status filter (`approvalStatus`, then the list's sort keys); Mongoose builds it on startup while `autoIndex` is on (the default). If your deployment turns `autoIndex` off, create it yourself, e.g. `db.expenses.createIndex({ approvalStatus: 1, date: -1, createdAt: -1, _id: -1 })`.

Where an expense was added (portal or Telegram) is recorded from this release on; older expenses show no mark. Optionally run `npm run migrate:expense-source` once to fill it in where it can be told (expenses created before a bot was first connected are marked as portal; ones with a saved bot draft, the bot's default title or a receipt named by the bot as Telegram). It only sets the missing field, so it is safe to run again and needs no maintenance window.

If you use the Telegram bot, connect it from the deployed app (see [Set up the Telegram bot](#7-set-up-the-telegram-bot-optional)), and use a separate bot for each environment.

Before the first deployment containing the asset register, take a database backup and run
`npm run migrate:assets` once against the target MongoDB database. The migration backfills
allocation counters and batch identifiers, resolves duplicate open assignments by retaining the
newest as current, and creates the uniqueness indexes required for safe concurrent writes. Run it
during a maintenance window with expense and asset writes paused.

## License

Private — internal use only.
