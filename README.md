# Mukesh Sales Corporation — B2B Ordering (web)

A wholesale ordering web app for retailers and the Mukesh Sales back office,
which distributes ladies’ and gents’ innerwear and nightwear.
**React + Vite** in the browser, **Supabase** (Postgres, Auth, Storage, Realtime)
as the whole backend. There is no separate server: every business rule lives in
the database as Row Level Security policies and SQL functions.

```
supabase/
  config.toml                      local CLI config (phone sign-up on)
  migrations/                      schema, RLS, RPCs and storage, applied in name order
  go-live/                         queries that update an older live database
web/
  src/lib/          supabase client, typed queries, cart store, formatting
  src/components/   UI kit, motion helpers, app shells
  src/features/     auth · catalogue · cart · orders · notifications · about · account · admin
  public/brand/     the MSC logo (as supplied, plus a cropped transparent copy and icons)
```

## What it does

**Retailers** sign up with **email and password**. On their first visit they enter their
shop details once (shop name, mobile, GSTIN, area, city and state), and ordering
stays locked until they do. They browse the catalogue, add **packs** (for
example 2 packs of size M, 6 pieces each) to a cart that is saved per user, and
place orders. They can then track and cancel open orders, read alerts, edit
their details and delete their account. They never see a bill, an invoice or
an MRP.

The home page shows the brands, the categories (each with a drawing), the most
popular designs and a feed of updates. The **catalogue** is one page: choose a
brand and a category, search, and sort by Most popular, Newest or A–Z. A design
opens in a sheet with its photos and a pack stepper for each size. Orders are
**never refused for lack of stock**, and nothing a retailer sees mentions stock,
part deliveries or pending packs. There is also an About Us page.

**Admins** get:
- a dashboard: stock figures, open orders, today's orders, this month's packs, active retailers, a 14-day chart and a product summary by company
- **Stock** (`/admin/stock`): company → product → size. Add, take out or count packs, set low-stock alerts, and read every change that was made
- **Orders** (`/admin/orders`): send what is ready, correct a delivery, close the rest, reopen, cancel or delete; write an order for any shop; change any order's products, packs, shop or note
- **Pending** (`/admin/pending`): the **Pending list** (who is waiting for what) and the **Master list** (the same packs added up to buy from). Add entries by hand, change totals, receive stock
- every bill and list as **PDF or Excel** with the logo behind it: order, dispatch and pending bills, stock list and history, Pending and Master lists
- categories with sizes and a garment drawing that can be changed and downloaded as a PNG
- company management: add a company (name + logo upload), open it to see its products, add or edit
  products (name, category, MRP, colours, sizes, image URLs or uploads, pack of), hide or show a company
- alerts on the dashboard when companies or products are added, and a box to post, schedule or edit updates on every retailer's home page
- people management: retailer history, shop details, pausing and restoring accounts, deleting a paused account, approving admins
- live alerts

**Admin access** is hidden. On the sign-in screen, press and hold the logo (on
desktop, the small dot at the top right) to reveal it, then use **Request admin access** with an email that isn't a
retailer account. Someone who signed up as a retailer by mistake can tap
"I'm staff, not a retailer" on the shop-details screen instead. The first person
to do this becomes the **owner** automatically, and every later admin waits for
any active admin's approval.

## How the rules are enforced

| Rule | Where |
|---|---|
| Who can read or write each table | RLS policies plus explicit column grants |
| Order snapshots | `create_order()` copies product, company and pack details onto each line, so later edits never change a placed order |
| No double orders | Idempotency key per checkout, `unique (retailer_id, idempotency_key)` |
| Order states | `set_order_status()`: placed → completed or cancelled. Only an admin can reopen one (`admin_reopen_order()`) |
| Stock and pending | Each order line is always sent + set aside + pending + closed. Free packs are set aside when an order is placed, and new stock goes to the oldest pending order first |
| Office facts stay in the office | Stock, part deliveries, pending packs and MRP are in admin-only tables and functions, and the admin pages are a separate download |
| Nobody can promote themselves | `protect_profile` trigger, and `role` can't be updated at all |
| Paused users | Every policy checks `is_active_user()` |
| Audit trail | Triggers write `audit_logs` on every catalogue, order and profile change |
| Products | `save_product()` validates and writes a product and its per-size packs in one transaction; no duplicate name within a company's trade |
| Companies | Logo required for new companies, names unique ignoring case; retailers only ever see active companies (RLS) |
| Updates | Adding a company or product posts one `announcements` row (and alerts admins) from a trigger, so a failed save never announces |
| Photos & logos | Re-encoded to WebP in the browser (which strips EXIF/GPS); buckets `product-images` (5 MB) and `company-logos` (2 MB) accept only images, and only admins can write |
| Stock | Not tracked. The app is a catalogue plus ordering |
| Prices | No selling prices: orders store packs and pieces only, and no browser can read the old rate column (column privileges) |
| MRP | Kept on each product for the office only. No browser can read the column; the admin product form gets it from `product_mrp()`, which refuses anyone who isn't an admin |
| Super admin | The owner (`is_owner`) is the super admin: only they pause, restore or delete another admin. Any active admin can approve or add admins (`invite_admin()`; invited emails become admins on sign-up) |
| Browser security | `web/vercel.json` sets a Content-Security-Policy, HSTS, no framing, no MIME sniffing |
| Deleting accounts | `admin_delete_account()`: only a paused account, never the owner, admins only by the owner; orders are kept with their shop snapshot |
| Bills | Admins only, from the order page. Built in the browser from the order (`web/src/features/orders/bill/`): PDF by jsPDF, Excel by `write-excel-file`. One row per design with its sizes as columns, packs and total quantity; no amounts. The MSC logo sits behind every page |

## Setup

### 1. Create the Supabase project
1. Create a project at supabase.com. The region nearest your users is **Mumbai (ap-south-1)**.
2. Apply the schema with **either**:
   - the CLI (from this folder):
     ```bash
     npx supabase link --project-ref <your-ref>
     ```
     ```bash
     npx supabase db push
     ```
   - or paste each file in `supabase/migrations/` into **SQL Editor** and run them **in name order**:
     `20261102000000_init.sql`, then `20261103000000_google_sign_in.sql`, then
     `20261104000000_company_navigation.sql`, then `20261105000000_admin_delete_account.sql`, then
     `20261106000000_orders_without_prices.sql`, then `20261107000000_no_mrp.sql`, then
     `20261108000000_super_admin.sql`, then `20261109000000_category_sizes.sql`, then
     `20261110000000_admins_add_admins.sql`, then `20261111000000_categories.sql`, then
     `20261112000000_delete_data.sql`, then `20261113000000_scheduled_updates.sql`, then
     `20261229000000_mrp_for_admins.sql`, then `20261229000100_mrp_private.sql`, then
     `20261230000000_stock_and_pending.sql`, then `20261230000100_popularity_artwork_edits.sql`,
     then `20261231000000_security_hardening.sql`.

**Updating a site that is already live** needs a different order, or the
catalogue stops loading:
1. Take a database backup, and check that every file up to
   `20261113000000_scheduled_updates.sql` has been run.
2. Run `20261229000000_mrp_for_admins.sql`, `20261230000000_stock_and_pending.sql`
   and `20261230000100_popularity_artwork_edits.sql`. The old website keeps working.
3. Put the new website live.
4. Run `20261229000100_mrp_private.sql`. A tab left open on the old version needs a refresh.
5. Enter opening stock under **Stock**, one company at a time. Sizes you haven't
   counted yet work as they did before.

`supabase db push` runs every file in name order, so don't use it for this update.

`supabase/go-live/` has the same steps as three queries to paste into the SQL
Editor: `1-backup.sql`, `2-update.sql` (it stops without changing anything if the
backup or an earlier file is missing), then `3-after-new-site-is-live.sql`. They
are only for a database from before this update; a new project doesn't need them.

`4-security.sql` is the security update of December 2026. It can be run at any
time after `2-update.sql`, before or after the new website.

## Phone app

The website installs like an app: Android and desktop Chrome show an Install
button on the home page, and iPhones get the Share > Add to Home Screen hint.
`web/public/sw.js` only shows a "No internet" page; it never stores the app or
anyone's data, so a new version is live as soon as it is deployed.

Effects live in `web/src/components/effects/`. The ones that follow a mouse
are off on touch screens, and movement stops for people whose device asks for less.

### 2. Email sign-in
In **Authentication → Sign In / Providers → Email**, keep **Email** on.
- **Confirm email**: while it's on, every sign-up must click a link in their
  inbox. Supabase's built-in mailer **only delivers to members of your Supabase
  team** and sends just a few emails per hour, so either:
  - turn **Confirm email** off while testing, or
  - add your own SMTP under **Authentication → Emails → SMTP Settings**
    (Resend, Brevo, Zoho, Gmail SMTP…) before real retailers sign up.
- In **Authentication → URL Configuration**:
  - Set **Site URL** to your live address, e.g. `https://your-app.vercel.app`
    (no slash at the end). If this still says localhost, every email link opens
    `localhost` on the retailer's phone.
  - Under **Redirect URLs** add `https://your-app.vercel.app/**`, plus
    `http://localhost:5173/**` if you also test locally.
- In **Authentication → Emails → Templates**, point the links at `/auth/confirm`
  so they work on any device or mail app (the default links only work in the
  browser that asked for them):
  - **Confirm signup**: `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email`
  - **Reset password**: `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery`
- Recommended before launch, in **Authentication**: minimum password length 8,
  **leaked password protection** on, and a CAPTCHA (Turnstile or hCaptcha) on
  sign-up if spam accounts appear.

**Google sign-in (optional, later)** is built but switched off. To use it, set up
the Google provider in Supabase (an OAuth client from Google Cloud with
`https://<your-ref>.supabase.co/auth/v1/callback` as its redirect URI), then add
`VITE_ENABLE_GOOGLE=true` to `web/.env.local`. A "Continue with Google"
button then appears under the email form.

### 3. Run the web app
```bash
cd web
```
```bash
npm install
```
Copy `web/.env.example` to `web/.env.local` and fill in the project URL and the
publishable (anon) key from **Project Settings → API**. Never use the
service-role key here.
```bash
npm run dev
```
Open http://localhost:5173, register the first admin through the hidden staff
link (that person becomes the **super admin**), then add your companies (with
logos) under **Companies** and their products. Any admin can add more admins
under **People → Admins → Add an admin**.
Categories can be created while adding a product, and renamed under `/admin/trades`.

### Try it without Supabase
```bash
npm run local
```
This opens the whole app on http://localhost:5174 with sample shops, products and
orders. It uses the real files in `supabase/migrations/` on an in-memory
database, never touches your Supabase project, and forgets everything when
stopped. The sample sign-ins are in `web/local/seed.mjs`. Live updates between
open pages aren't imitated.

### Checks
`npm test` also runs the files in `supabase/migrations/` against an in-memory
Postgres (PGlite): stock and pending rules, privacy, popularity, MRP, upgrading
a live database, and long runs of random office actions.
```bash
npm run typecheck
```
```bash
npm test
```
```bash
npm run build
```

## Deploying
`web` is a static site: run `npm run build`, then host `dist/` on Vercel,
Netlify or Cloudflare Pages. Add a SPA fallback that rewrites all routes to
`/index.html`, and set the two `VITE_` variables in the host's environment.
Also add the deployed URL to **Authentication → URL Configuration**.

## Not built yet
- **TallyPrime sync.** Planned as an Edge Function or worker that reads completed orders.
- **Email alerts** for admin requests. Every active admin gets an in-app alert today; sending an email needs an Edge Function.
- **Clean-up of abandoned sign-ups** (accounts that never confirmed their email or entered shop details). This is a small `pg_cron` job.
- **A test of two orders at the same moment.** The in-memory test database allows one connection. The functions take a lock for this, but try it on a separate Supabase project.
- **A CI workflow** that runs the checks on every push.
- **Dark mode.**
