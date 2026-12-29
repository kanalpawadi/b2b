# Stock, pending and catalogue update: build plan

Written 29 December 2026 against commit `71071b3`. **All five stages were built the same day** on the branch `stock-and-pending-update`, using the first answer in each row of the table at the end. For how to put it live, see “Updating a site that is already live” in the [README](../README.md).

It covers items 2–14 of the update list. **Item 1 was missing from the list** and is not covered.

## The five stages

| Stage | What you get | Items | Database update | Goes live |
|---|---|---|---|---|
| 1 | Security fixes, uncropped photos, page polish, admin-only order bill in PDF and Excel | 2, 3, 5, part of 14 | Small | On its own |
| 2 | New catalogue: brand and category filters, grid, detail sheet | 4 | None | On its own |
| 3 | Stock counts, stock history, Stock page, stock downloads | 9, part of 12 | Large | **Together with stage 4** |
| 4 | Automatic allocation, Pending list, Master list, manual orders, full order editing, all other bills | 6, 10, 11, 13, rest of 12 | Large | **Together with stage 3** |
| 5 | Popularity sorting, category artwork | 7, 8 | Medium | On its own |

Tests (item 14) are written in every stage, not left to the end.

Stages 3 and 4 go live together because stage 3 alone would let you enter counts that orders don't reduce. The counts would be wrong within a day.

---

## Rules the plan is built on

### Stock words

| Word | Meaning |
|---|---|
| **On shelf** | Packs physically in the godown |
| **Set aside** | Packs on the shelf already promised to an order |
| **Free** | On shelf minus set aside |
| **Sent** | Packs that have left for the shop |
| **Pending** | Ordered, but not yet set aside or sent |
| **Closed** | Pending packs you decided not to supply |

For every order line, ordered = sent + set aside + pending + closed. The database enforces this.

Stock is counted in **packs, per size**. It can't be counted per colour, because orders don't record a colour.

### Example

Size M has 6 packs on the shelf. A shop orders 10.

| Step | On shelf | Set aside | Free | Pending | Sent | The shop sees |
|---|---|---|---|---|---|---|
| Order placed | 6 | 6 | 0 | 4 | 0 | Open |
| You send what's ready | 0 | 0 | 0 | 4 | 6 | Still Open |
| 15 packs arrive | 15 | 4 | 11 | 0 | 6 | No change |
| You send the rest | 11 | 0 | 11 | 0 | 10 | Completed |

### Decisions

1. **Orders are never refused for lack of stock.** Whatever is free is set aside and the rest becomes pending.
2. **New stock goes to the oldest pending order first**, automatically. An admin can move packs that are set aside from one order to another.
3. **A product is "not counted" until you enter its opening stock.** Not-counted products work as they do today and never create pending packs.
4. **Orders placed before a product's first count don't touch its stock.** Enter the packs left over after those orders.
5. **Stock never goes below zero.** If a recount finds fewer packs than are set aside, the newest orders give theirs up first and those packs become pending.
6. **Shops see nothing about stock, pending packs or bills.** An order stays "Open" for the shop until you complete it, even after part of it has been sent. Its page lists what was ordered.
7. **A shop can cancel only while nothing has been sent.** After that, the app asks them to call the office and doesn't say why.
8. **Orders keep their three states** (placed, completed, cancelled), so existing totals and filters keep working. "Part sent" is shown to admins only and stored in the admin-only tables, because a shop's browser can read every column of its own orders.
9. **Admins can edit every step**, including completed and cancelled orders. Each edit records the old value, the new value, who made it and when.
10. **Bills are for admins only**, carry no prices, have the MSC logo in the background, and download as PDF or Excel.

### What admins can edit

| Step | Today | After the update |
|---|---|---|
| Company, category, product | Editable | Same |
| Update posts | Post and delete only | Can also be edited |
| Shop details | Only the shop can edit them | Admins can correct them too |
| Order lines, shop and note | Locked once placed | Add or remove products, change packs, shop or note |
| Order status | Completed and cancelled are final | Can be reopened |
| Packs set aside | Not there | Move to another order, or take back |
| Packs sent | Not there | Correct the number; stock follows |
| Stock counts | Not there | Correct at any time, with a reason |
| Pending list | Not there | Add, edit and delete entries |
| Master list | Not there | Edit totals; you see which shops' entries change before saving |
| Bills | Made from the order | Edit the order and download again; the Excel file can also be edited |

- **The history itself can't be edited.** A mistake is fixed with a new correction, so you can always see what happened.
- When an admin changes an order's lines, the shop sees the new lines and gets a plain "Your order was updated" alert.
- Reopening a cancelled order sets aside free packs again. The rest becomes pending.
- Shops can edit their cart, but not an order they have placed.

### Bills and downloads

Every document downloads as **PDF** or **Excel**.

| Document | What it shows | Stage |
|---|---|---|
| Order bill | Everything one shop ordered | 1 |
| Stock list | On shelf, set aside and free, by company | 3 |
| Stock history | Every change for a product or a period | 3 |
| Dispatch bill | What was sent in one delivery | 4 |
| Shop pending bill | Everything one shop is waiting for | 4 |
| Pending list | All shops, with your current filters | 4 |
| Master list | What to buy, for all companies or one | 4 |

- **Design:** a large, faint MSC logo behind the content, the logo and shop details at the top, the app's colours and typefaces, size columns as on today's bill, clear totals and page numbers.
- **PDF:** the background logo appears and prints on every page.
- **Excel:** real cells, so you can sort, edit and add up, with coloured headings. The logo sits *behind* the cells, so it never gets in the way of clicking or editing. That takes two copies: Excel's sheet background, which shows on screen but doesn't print, and a header picture, which prints behind every page. Tested in Excel on 29 December 2026.
- **Excel package:** `write-excel-file`, which has no known vulnerabilities (checked 29 December 2026). The better-known `exceljs` has three, which would undo the security work in stage 1. The version without background workers is used, because the live site's security settings would block them.

---

## Stage 1: Security, photos and polish

**Status:** built and tested on 29 December 2026. Not yet committed, put live, or run on the live database.

**Work**
- Update `vite` (critical) and `dompurify` (high, used by the PDF library). The Vite problem affects only a development server exposed to a network, not the live site.
- Stop sending MRP to retailers. It isn't shown to them, but their browsers receive it. The admin product form will read it through an admin-only function.
- Show product photos whole (`object-contain`) inside a framed card. One shared component, `ProductImage`, controls every product photo, so this is one change plus a check of each screen.
- Polish Landing, Shell, sign-in, Home, Company, Cart, Alerts and Dashboard. The five colours are already the app's palette, so this is spacing, hierarchy, contrast and consistency, not a new look.
- Leave the About page text exactly as it is.
- Remove the invoice from retailers. Today it downloads by itself after an order is placed, and there is a button on the order page. Both go, along with the text that mentions them.
- Give admins the order bill in the new design, as PDF and Excel.
- Correct the README, which still says the app has no MRP and lists only some of the database files.

**Order of release:** add the MRP function, put the new site live, then close the old access. The reverse order would break the live catalogue. A tab left open on the old version will need a refresh.

**Done when**
- `npm audit` reports 0 vulnerabilities and the order bill downloads correctly for admins, as PDF and Excel.
- A retailer finds no bill or invoice button anywhere, and nothing downloads after placing an order.
- The MSC logo shows behind every page of the PDF, and in the Excel file opened in Excel.
- A retailer account can't read MRP, even by calling the database directly.
- Tall, wide and square photos all show uncropped on phone and desktop.

---

## Stage 2: New catalogue

**Work**
- One catalogue page with brand and category filters, usable together or alone.
- A product grid: two columns on phones, up to four on desktop.
- Tapping a product opens a detail sheet with a photo gallery, colours, description and a pack stepper for each size. It reuses the app's existing sheet and stepper.
- Sorting by Newest and A–Z. Most Popular arrives in stage 5 and then becomes the default.
- Products load page by page. Today the app loads at most 500 at once.
- Filters, sorting and the open product live in the web address, so the Back button closes the sheet and links can be shared.
- Old links keep working. Update posts already point to the current company and category pages, so those addresses will redirect.

**Done when**
- A shop can go from Home to a filled cart without leaving the grid.
- An old "New from …" update opens the right product.
- Carts saved before the release still work.

---

## Stage 3: Stock

**Database**
- A stock table with one row per product size: on shelf, set aside and low-stock level.
- A stock history table. Each change records who, when, how many, why, the order (if any) and the balance after it. Entries can't be edited or deleted. The super admin's "Clear all data" is the one exception.
- Both tables are **readable by admins only**. Stock is never added to the existing pack or order-line tables, because retailers' browsers can read every column of those.
- Functions to set opening stock, receive stock, correct a count, update many sizes at once and set low-stock levels. Nothing else can change stock.

**Changes to existing behaviour**
- Removing a size from a product switches it off instead of deleting it. Today the pack record is deleted, which would take its stock with it.
- "Pack of" can't change while a product has stock or unfinished orders, because 10 packs of 6 are not 10 packs of 12.
- A product or company with set-aside or pending packs can't be deleted. You can still hide it.
- "Clear all data" also clears stock and pending records.

**Stock page (`/admin/stock`)**
- Company → product → sizes, with on shelf, set aside and free for each size.
- Quick add or remove with a reason, and bulk entry for all sizes of a product.
- Filters for low stock, out of stock and not counted.
- History for each product.
- A low-stock alert to admins when free packs drop to the level you set.

**Menu:** the phone menu already has five items. Orders, Stock and Pending get their own buttons, and less-used pages move under "More".

**Done when**
- The history always adds up to the current count.
- A retailer account gets nothing back when it asks the database for stock.
- Removing a size and adding it back keeps its stock.

---

## Stage 4: Allocation, pending and manual orders

**Allocation**
- Placing an order sets aside free packs and records the rest as pending, in the same step as saving the order.
- Two shops ordering the last packs at the same moment can't both get them. The database handles them one at a time.
- New stock, cancelled orders and deleted orders release packs, which go to the oldest pending orders.

**Orders page (`/admin/orders`)**
- Each line shows ordered, set aside, pending and sent.
- "Send ready items" sends what is set aside. If nothing is left over, the order completes. Otherwise admins see it as part sent. Each send is saved with its date, so it has its own dispatch bill.
- "Close the rest" ends the pending part and completes the order. The shop sees only "Completed", so tell them yourself which packs were dropped.
- **Manual orders:** pick a registered shop, or type a shop name, phone and city. Registered shops see the order in their history and get an alert.
- **Editing:** every order can be changed at any stage, as listed in "What admins can edit". Packs already sent must be corrected before a line can go below them.
- **Note editing:** the shop can see the note, and the previous version is kept in the audit log.
- **Deleting an order** (already possible) also returns its set-aside packs. Packs already sent are not returned. Deleted orders will also be recorded in the audit log, which doesn't happen today.

**Pending page (`/admin/pending`)** has two lists, both for admins only.

*Pending list: who is waiting.* One row per shop, order, product and size, oldest first. Filter by shop, company, category or product.

| Shop | Order | Product | Size | Ordered | Sent | Pending |
|---|---|---|---|---|---|---|
| Shop A | #1041 | Cotton vest | M | 10 | 6 | 4 |
| Shop B | #1043 | Cotton vest | M | 5 | 0 | 5 |
| Shop B | #1043 | Cotton vest | L | 3 | 0 | 3 |

- **Create:** add an entry by hand, for example from a phone call. It counts in the totals but gets no stock until you turn it into an order.
- **Edit:** reduce the quantity or add a note. To go above what was ordered, edit the order.
- **Delete:** closes the entry with a reason and keeps the record.

*Master list: what to buy.* The Pending list added up per product and size, grouped by company. With packs of 6, the rows above become:

| Company | Product | Size | Shops waiting | Pending packs | Pieces |
|---|---|---|---|---|---|
| Company X | Cotton vest | M | 2 | 9 | 54 |
| Company X | Cotton vest | L | 1 | 3 | 18 |

- Totals can be edited here. Lowering one shows which shops' entries will change, newest first, before you save. Raising one adds an entry marked "Office".
- The two lists always match, because the Master list is the Pending list added up.
- Tapping a row shows the shops waiting for it.
- A "Receive stock" button on each row adds the packs that arrive, the same as on the Stock page.

*How the lists fill and clear*
1. An order comes in short, and the missing packs appear in both lists.
2. You buy from each company using the Master list.
3. You enter the packs that arrive. They are set aside for the oldest orders first.
4. Both lists go down by themselves, and those orders show packs ready to send.

**What shops see**
- An order is "Open", "Completed" or "Cancelled", with the packs they ordered. The page labels them as ordered, not as sent.
- Nothing about stock, part sending, pending packs or bills, on any page or in any alert.
- The completion alert says only that the order is completed. Today it also says the order is "on its way", which wouldn't always be true.

**Done when**
- The stock example near the top of this plan passes as an automated test, line by line.
- The Master list always equals the Pending list added up, after orders, new stock, edits and cancellations.
- Two simultaneous orders for the last pack give one set aside and one pending.
- Editing, reopening or correcting an order leaves stock, set-aside and pending packs adding up exactly.
- Every document matches the screen it came from, in PDF and Excel.
- A retailer account finds no pending or stock numbers on any page, in any alert, or by asking the database directly.

---

## Stage 5: Popularity and category artwork

**Popularity**
- Score over the last 90 days: 3 points per pack sent, 1 point per cart add.
- A shop's cart adds count once per product per day, so one shop can't push a product up by adding it repeatedly.
- Completed orders from before this update count as sent, so the ranking isn't empty on day one.
- Ties show the newest first. Most Popular becomes the default, beside Newest and A–Z.
- Shops receive only the order of products, never the scores.
- **The Privacy Policy must change in the same release.** It currently says "we do not run analytics on you". It needs a line saying cart adds are counted to rank products.

**Category artwork**
- Garment drawings in the app's palette, chosen from the category name: vest, brief, trunk, bra, panty, slip, nighty, night suit and thermal, with folded cloth as the fallback.
- If the guess is wrong, an admin picks the garment from a list.
- Live preview and PNG download in Admin → Categories.
- Shown for categories in the catalogue filter, and wherever a category has no product photo.

This part doesn't depend on stock, so it can move to stage 2 if you want it sooner.

**Done when**
- Adding a product to the cart 20 times in a day from one shop adds 1 point.
- Every category has artwork, including names the app doesn't recognise.
- The downloaded PNG matches the preview.

---

## Testing

- **Web code (Vitest):** artwork choice, stock display and filters, popularity sort options, sizes, cart and Supabase error messages. Nine tests exist today for the last three.
- **Database rules:** stock, allocation and scoring live in the database, so web tests can't prove them. The same test run will load the real database files into an in-memory Postgres (PGlite, a new development-only package) and check them there.
- **Simultaneous orders:** in-memory Postgres allows only one connection, so this one is tested on a separate Supabase test project.
- **On screen:** each stage is checked as a retailer and as an admin, on phone and desktop sizes.

## Releasing each stage

1. Confirm all 12 existing database files have been run on the live Supabase project. The repo can't show this, so it needs checking there.
2. Take a database backup.
3. Try the stage on a separate Supabase test project. This matters most for stages 3 and 4.
4. Run the new database files on the live project, then put the new site live. Stage 1 has its own order, given above.
5. Check one retailer account and one admin account.

After stages 3 and 4 go live, enter opening stock one company at a time. Products you haven't reached stay "not counted" and keep working as they do today.

## Not included

TallyPrime sync, stock per colour, prices, dark mode, supplier purchase orders and returns from shops.

---

## Please confirm

The plan uses the first answer in each row unless you say otherwise.

| # | Question | Plan uses | Alternative |
|---|---|---|---|
| 1 | What was item 1 on your list? | Not covered | Send it and I'll add it |
| 2 | Can shops still see their own orders, with what they ordered and Open or Completed? | Yes | Hide order history too |
| 3 | Who can edit orders and stock? | Every admin | Super admin only for some steps |
| 4 | Is the popularity formula right? | 3 per pack sent, 1 per cart add, 90 days | Other weights or period |

Questions 2–4 don't affect stages 1 and 2. Item 1 might, so please send it first.
