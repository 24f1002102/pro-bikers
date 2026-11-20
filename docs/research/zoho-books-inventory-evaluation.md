# Zoho Books and Zoho Inventory: integration evaluation (Phase 8 research)

**Date:** 2026-11-18 · **Base:** `integration/P02 @ 2f3cace` · **Branch:** `parallel/P08-zoho-evaluation`
**Mode:** read-only research. No code, no SQL, no Supabase connection, no `.env` read, no new dependency.
**Governing text:** `ProBikers_Master_Project_Context_Revised.md` §5.5 and §9 Phase 8 ("Evaluate Zoho Books and Zoho Inventory separately").
**Inputs read:** `CLAUDE.md`, the master context doc, `docs/audit/phase-01-architecture-audit.md`, `docs/orchestration/phase-02-contract.md`, `src/lib/supabase.ts`.

Labels: **[Doc]** = taken from an official Zoho page (URL in §9, checked 2026-11-18). **[3rd-party]** = reseller or blog, not
confirmed by Zoho. **[Unconfirmed]** = could not be verified; check before relying on it. **[Repo]** = verified in this repository.
**[Owner]** = needs a business answer.

---

## 0. Summary

- Zoho Books and Zoho Inventory are **two apps on one shared organisation and database**. When both are enabled they share the
  same `organization_id`, items, contacts and sales orders, and changes sync both ways **[Doc]**. "Books vs Inventory" is
  therefore not a choice between two separate systems. It is a choice about **how much stock/order logic lives in Zoho**.
- The master doc says **Zoho Books is already used separately** and Google Sheets serve as an inventory reference (§5.5). The
  plan, data centre and how invoices are raised today are unknown **[Owner]**.
- Phase 2 makes **Supabase the stock authority for online orders**: `create_order` locks product rows and decrements
  `stock_quantity` / `variant_stock` atomically (`phase-02-contract.md` §create_order) **[Repo]**. Zoho cannot take part in
  that transaction: it is a remote API with a 100 requests/min and plan-based daily cap and no transactional reservation from outside.
- **Recommendation (detail in §7):** first a **Books-only, one-way, asynchronous push** of finished sales and service jobs as
  GST invoices/sales receipts, through an outbox table and a server-side worker. **Do not adopt Zoho Inventory** as the stock
  authority during these phases. Until the owner answers the §1 questions, a **manual CSV export** is the cheapest bridge.

---

## 1. Questions the owner must answer first

Nothing in §2–§6 should be built until these are answered. They extend master §12 Q1 and Q2.

| # | Question | Why it matters |
|---|---|---|
| Q1 | Which Zoho products and plan do you pay for today (Books Free/Standard/Professional/Premium/Elite/Ultimate? Inventory?) and on which data centre (`zoho.in` or `zoho.com`)? | API base URL, daily call limit, availability of e-invoicing and webhooks all depend on it (§2.5, §3.5) |
| Q2 | Is ProBikers GST-registered? Under which GSTIN/state? Composition scheme or regular? | Decides tax invoice vs bill of supply, CGST+SGST vs IGST, and whether HSN codes are needed on every line |
| Q3 | Was aggregate annual turnover (all GSTINs under the PAN) above **₹5 crore** in any year since 2017-18? | E-invoicing (IRN) is mandatory only above ₹5 crore, and only for **B2B** invoices. B2C sales do not need IRN **[Doc: GSTN FAQ]** |
| Q4 | Do any online customers need a **B2B invoice with their GSTIN** (cycling clubs, corporates)? | Checkout would need an optional GSTIN field; B2B invoices may need e-invoicing (Q3) |
| Q5 | How are website orders and service jobs entered in Zoho Books **today**? By hand, per order? Daily summary? Not at all? | If staff already key them in, an automatic push creates **duplicates** unless the manual step stops on the same day |
| Q6 | Is the **in-store counter (POS)** billed in Zoho Books? Does Books "track inventory" on those items? | In-store sales reduce the same physical stock the website sells. This is the core stock-conflict question (§3.3) |
| Q7 | **Which system is the source of truth for stock**: Supabase (website admin), Zoho, or the Google Sheet? (master §12 Q1) | Decides sync direction. Two writable masters without a ledger will drift |
| Q8 | How many **stock locations** (shop floor, back store, warehouse)? | Multi-location needs Zoho Inventory or Books Elite+; Books alone has one quantity per item **[3rd-party]** |
| Q9 | Are website prices **GST-inclusive** (MRP style)? What GST rate and HSN code applies to each category (bicycles, parts, apparel, helmets, service labour)? | Needed for `is_inclusive_tax`, `tax_id` and `hsn_or_sac` on every line. Rates must come from the shop's CA, not from this report |
| Q10 | When should the invoice be raised: order placed, confirmed, dispatched, or delivered/paid? And for service: on completion or on estimate approval? | Decides which status transition writes the outbox event (Phase 3/6 dependency) |
| Q11 | How are COD and UPI collections recorded in Books today (one receipt per order, or a daily deposit)? | Sales receipt (paid at once) vs invoice + customer payment later |
| Q12 | Who owns the Zoho admin account and can authorise an API client (Zoho API Console)? | The OAuth grant must be done by a Zoho admin; the refresh token belongs to that user |

---

## 2. Zoho Books

### 2.1 What it would do for this store
- GST-compliant tax invoices, credit notes and receipts with the shop's GSTIN, place of supply and HSN/SAC per line.
- E-way bills and (from Standard plan) e-invoicing/IRN push for B2B invoices **[Doc: Books India plan comparison]**.
- Accounting: sales, COGS (if items track inventory), receivables (COD outstanding), GST returns data, P&L.
- Basic item stock: Books items have **stock tracking and reorder points on every plan**, but a single quantity per item, no
  warehouses below Elite, and no variant/item-group modelling of its own **[Doc for tracking; 3rd-party for the limits]**.

### 2.2 Integration points

| ProBikers event | Zoho Books call | Notes |
|---|---|---|
| New customer on first synced order | `GET /contacts?email=` then `POST /contacts` | Store `zoho_contact_id` in a mapping table. Guest checkout (Phase 2) means many contacts have only name/phone/email |
| Order reaches the agreed invoice point (Q10) and is unpaid (COD) | `POST /invoices` (optionally `POST /invoices/{id}/status/sent`) | `reference_number` = our `order_number` (`PB-YYMMDD-NNNNN`) |
| Order paid in full at the agreed point (UPI) | `POST /salesreceipts` (invoice + payment in one document) | Or invoice + `POST /customerpayments` |
| COD cash collected later | `POST /customerpayments` applied to the invoice | Depends on Phase 3 `payment_status` transition to `paid` |
| Order cancelled after invoicing | `POST /invoices/{id}/status/void` (or a credit note) | Must happen exactly once, like the stock release in master §6.4 |
| Return / refund | `POST /creditnotes` + refund | Phase 7 return flow |
| Service job completed (Phase 6) | `POST /invoices` with service lines (SAC) and any parts | Service parts are not modelled in our schema yet (gap) |
| B2B invoice and Q3 says e-invoicing applies | `POST /invoices/{id}/einvoice/push` | Only if the customer gave a GSTIN (Q4) |

Endpoint paths are from the Books v3 API reference; the base URL for India is `https://www.zohoapis.in/books/v3/` and every call
needs `organization_id` **[Doc]**.

### 2.3 Data mapping (our schema → Books invoice)

Our columns come from `phase-02-contract.md` (orders, `order_items`, `service_requests`) **[Repo]**.

| Books field | Source | Gap / note |
|---|---|---|
| `customer_id` | `zoho_contact_map` lookup by `orders.customer_email` / phone | Email is optional for guests; fall back to phone. Dedup rules needed |
| `reference_number` | `orders.order_number` | Unique per order; used as the idempotency check (§4.3) |
| `invoice_number` | Zoho auto-number, **or** `order_number` with `ignore_auto_number_generation=true` | Owner/CA choice. GST law wants one continuous series per GSTIN, so mixing website and counter numbering needs care **[Owner]** |
| `date` | Date of the agreed status transition (Q10), Asia/Kolkata | |
| `gst_treatment` | `consumer` by default; `business_gst` if a GSTIN is captured | GSTIN capture does not exist today |
| `place_of_supply` | State code from the delivery address (`TN` for Chennai) | Address is free text (`delivery_address`); needs a structured state field or a parser. Inter-state → IGST |
| `is_inclusive_tax` | Q9 | |
| `line_items[].item_id` | `zoho_item_map(product_id, variant_key) → zoho item_id` | **No SKU column exists** (audit §4 Inventory) **[Repo]**. Mapping must be built first (Phase 4) |
| `line_items[].name / description` | `order_items.product_name`, `brand`, `size`, `color` | Snapshots, so history is stable |
| `line_items[].rate` | `order_items.unit_price` | Server-computed in `create_order` **[Repo]** |
| `line_items[].quantity` | `order_items.quantity` | |
| `line_items[].hsn_or_sac`, `tax_id` | Per product/category table (new) | Not in `db_products` **[Repo]**. Must come from the CA (Q9) |
| `notes` / custom field | `orders.id`, `payment_method` | |
| Delivery charge / discount | none today (`subtotal = total_amount`) | Future columns |

Service request → Books invoice: `service_requests.reference` (`SR-YYMMDD-NNNNN`) as `reference_number`; package from
`service_packages` as a non-inventory service item (SAC); `pickup_delivery` and `priority` add-ons from `service_addons` as
further service lines; `total_price` must equal the invoice total. Parts fitted during a service have no table yet (Phase 6).

### 2.4 Pros and cons

| Pros | Cons |
|---|---|
| Already in use (master §5.5), so no new tool for staff | Needs HSN/GST data per product that the catalogue does not have |
| Removes double entry of online sales into accounts | Invoice numbering and timing are legal questions, not technical ones |
| One-way push is simple: Supabase stays authoritative, Zoho is a downstream ledger | Duplicates if the manual process does not stop (Q5) |
| Low API volume: about 2–5 calls per order; even the Standard cap of 2,000/day is far above a single shop's volume | Webhooks/custom functions (Zoho → us) need Books **Premium** or higher **[Doc]**; not needed for one-way push |
| Books items with "track inventory" will also reduce Books stock when invoiced, giving the accountant COGS | ...but that is a **second stock count** that will disagree with Supabase unless reconciled |

### 2.5 Cost (India, per organisation per month, excluding 18% GST) **[Doc: zoho.com/in/books/pricing, 2026-11-18]**

| Plan | Billed annually | Billed monthly | Users | API calls/day **[Doc]** | Relevant features |
|---|---|---|---|---|---|
| Free | ₹0 | ₹0 | 1 | 1,000 | e-way bills; no e-invoicing |
| Standard | ₹749 | ₹899 | 3 | 2,000 | + e-invoicing |
| Professional | ₹1,499 | ₹1,799 | 5 | 5,000 | + price lists |
| Premium | ₹2,999 | ₹3,599 | 10 | 10,000 | + webhooks, custom functions, warehouses **[Doc, column order inferred]** |
| Elite | ₹4,999 | ₹5,999 | 15 | 10,000 | + Zoho Inventory add-on inside Books **[Doc: Inventory help]** |
| Ultimate | ₹7,999 | ₹9,599 | 25 | 10,000 | |

Free-plan eligibility (turnover cap) was not checked **[Unconfirmed]**. Development effort is in §6.

---

## 3. Zoho Inventory

### 3.1 What it would do
Order and stock operations: item groups (variants), multi-location stock, sales orders → packages → shipments, purchase orders and
receives, inventory adjustments, serial/batch tracking (Premium+), barcode generation, courier integrations
**[Doc for features; 3rd-party for Indian courier list]**. Base URL for India: `https://www.zohoapis.in/inventory/v1/` **[Doc]**.

### 3.2 Variants and mapping to our catalogue

| ProBikers today **[Repo]** | Zoho Inventory **[Doc]** |
|---|---|
| `db_products` row = one product; `size`, `color` text; `variant_stock jsonb` = `{variant_key: qty}` | **Item group** (`POST /itemgroups`) with up to **3 attributes** (`attribute_name1..3`, e.g. Size, Colour) and one **item per combination**, each with its own `sku`, `rate`, `stock_on_hand` |
| `stock_quantity` int (sum, kept in step by `create_order`) | Stock is per item (variant) and per location; no "product total" to write |
| No SKU column; only ~10 of 157 workbook rows carry a code (`docs/probikers-catalogue-reconciliation.md`) | `sku` per item, expected unique |
| `stock_status` free text (`'Arriving Soon'`, `'Available on Order'`, ...) | No equivalent; would stay website-only |

Mapping each `(product_id, variant_key)` to a Zoho `item_id` needs a new mapping table and an agreed SKU. Creating those items
in bulk is **catalogue population, which is out of scope** (CLAUDE.md §6). Any item creation in Zoho would be a separate,
owner-approved task.

### 3.3 Conflict with the Phase 2/4 stock model
- Owner decision (Phase 2): **stock is decremented when the order is placed, atomically inside `create_order`** with
  `SELECT … FOR UPDATE` **[Repo]**. That guarantee exists only because the stock row lives in the same Postgres transaction.
- Zoho Inventory cannot join that transaction. Calling it synchronously during checkout would add latency, fail when Zoho is slow,
  consume the per-minute quota (100/min/org) and still could not lock stock against a counter sale happening at the same moment.
- Zoho's own model reduces stock at **shipment** (physical mode) or **invoice** (accounting mode); a sales order only "commits"
  stock **[Doc]**. Our model reduces at placement. Both are valid, but they must not both be authoritative.
- Phase 4 plans a `stock_movements` ledger, reservations, returns and adjustments **[Repo: audit §9]**. Zoho Inventory would
  duplicate all of that. Master §7: "Avoid duplicated sources of truth."

### 3.4 Sync direction options

| Option | How | Verdict |
|---|---|---|
| A. Supabase authoritative, push to Zoho | Each `stock_movements` row → Zoho inventory adjustment or sales order/invoice | Feasible, but counter sales entered in Zoho still never reach the website. Only works if **all** sales go through Supabase (Q6) |
| B. Zoho authoritative, pull into Supabase | Scheduled job reads `GET /items` (stock) and overwrites website stock; `create_order` still decrements the local copy between pulls | Oversell window between pulls; overwrites Phase 4 ledger; needs a safety buffer. Stock-change webhooks are not clearly exposed (community reports say adjustments do not trigger item webhooks) **[Unconfirmed]** |
| C. Bidirectional | Both sides write, both sides sync | **Not recommended.** Classic drift and double-decrement; needs per-movement IDs on both sides and conflict rules |
| D. Split allocation | A fixed online quantity per item lives in Supabase; the rest in Zoho; staff move stock between them by adjustment | Workable for a small shop with a low SKU count, but manual |

### 3.5 Pros, cons and cost

| Pros | Cons |
|---|---|
| Real variant/item-group model, multi-location, purchase receiving, barcodes | Duplicates Phase 4; forces a stock-authority decision the business has not made (Q7) |
| Shares data with Books automatically (same org) **[Doc]** | Requires SKUs and item creation for every variant first: catalogue work, out of scope |
| Courier integrations could help Phase 7 **[3rd-party]** | Webhooks only on "selective pricing plans" **[Doc]**; which ones is **[Unconfirmed]** |
| | Daily API caps (Free 1,000; Standard 2,000; Professional 5,000; Premium/Enterprise 10,000; 5 concurrent on Free, 10 on paid) **[Doc]**. Plan names in the API page differ from current pricing names (Standard/Premium/Plus/Enterprise), so the exact cap per current plan is **[Unconfirmed]** |

Cost: the official India pricing page served **USD** to our fetch (Standard $29, Premium $79, Plus $129, Enterprise $249 per org/month
billed annually; Free = 50 orders/month) **[Doc]**. INR prices from an authorised reseller: Standard **₹999**, Premium **₹2,299**,
Plus **₹4,999**, Enterprise **₹7,499** per org/month billed annually, excl. GST **[3rd-party, unconfirmed]**. Alternatively the
Inventory add-on is available inside Books Elite/Ultimate **[Doc]**.

---

## 4. Architecture (any Zoho option)

### 4.1 Rules
- **No Zoho secret in the browser.** Client ID/secret and refresh token never go into `VITE_*` variables or the bundle (master §8,
  CLAUDE.md §3). The SPA has no server today **[Repo]**, so this needs new server-side infrastructure. This is a **D5 decision**:
  Phase 2 chose Postgres RPC; outbound HTTPS to Zoho with secrets is better done in a **Supabase Edge Function** (secrets via
  the project's function secrets) than from Postgres (`pg_net` would put the token in SQL) **[Owner/ORCH decision]**.
- **Checkout never waits for Zoho.** A Zoho outage must not block or roll back an order (same rule as notifications, master §5.4).

### 4.2 Recommended flow

```mermaid
flowchart LR
  subgraph Browser
    SPA[React SPA<br/>anon key only]
  end
  subgraph Supabase["Supabase (Postgres)"]
    RPC["create_order / admin status RPCs<br/>(Phase 2/3)"]
    ORD[(orders, order_items,<br/>service_requests)]
    OUT[(integration_outbox<br/>status, attempts,<br/>next_attempt_at, last_error)]
    MAP[(zoho_contact_map,<br/>zoho_item_map,<br/>zoho_document_map)]
    TOK[(zoho_oauth<br/>private schema / Vault)]
    CRON[pg_cron every 1–5 min]
  end
  subgraph Edge["Edge Function: zoho-sync-worker"]
    W[claim batch<br/>FOR UPDATE SKIP LOCKED]
  end
  ZA[accounts.zoho.in<br/>token refresh]
  ZB[zohoapis.in/books/v3]
  ADM[Admin dashboard:<br/>failed / dead-letter view]

  SPA -->|rpc| RPC
  RPC --> ORD
  RPC -->|same transaction:<br/>insert event| OUT
  CRON -->|invoke| W
  W --> OUT
  W --> MAP
  W --> TOK
  W -->|refresh when < 5 min left| ZA
  W -->|POST contact / invoice /<br/>salesreceipt / payment| ZB
  ZB -->|ids| W
  W -->|done / retry / dead| OUT
  OUT --> ADM
```

### 4.3 Components
1. **Outbox table** (`integration_outbox`, or the Phase 5 `notification_outbox` generalised with a `channel` column). Events
   `order.invoiceable`, `order.paid`, `order.cancelled`, `service.completed` are inserted **inside the same transaction** as the
   status change (in the RPC, or by trigger), with `UNIQUE (event_type, aggregate_id)` so a repeated transition cannot enqueue twice.
   RLS: no client access at all; admin read-only view of failures.
2. **Worker** (Edge Function, triggered by `pg_cron`). Claims N rows with `FOR UPDATE SKIP LOCKED`, processes them serially (well
   under 100 req/min and the 10-concurrent cap), writes results back.
3. **OAuth** (server-based or Self Client in the Zoho API Console, accounts server `accounts.zoho.in`, `access_type=offline`)
   **[Doc]**:
   - Refresh token does not expire until revoked; access token lasts **1 hour** **[Doc]**.
   - Limits: max **10 access-token requests per 10 minutes**, max 10 active access tokens per refresh token, max **20 refresh
     tokens per user per client** (the 21st silently invalidates the oldest) **[Doc]**. So: cache the access token in the private
     table and reuse it until about 5 minutes before expiry; never mint a token per request; never re-run the grant casually.
   - Store the refresh token in Supabase Vault or a non-exposed schema readable only by the service role; never in a public table.
   - Least-privilege scopes, e.g. `ZohoBooks.contacts.CREATE,ZohoBooks.contacts.READ,ZohoBooks.invoices.CREATE,ZohoBooks.invoices.READ,ZohoBooks.invoices.UPDATE,ZohoBooks.customerpayments.CREATE`
     (sales receipts use the invoices scopes **[Doc]**). Exact scope list to be confirmed against each endpoint page.
   - Authorization header format per Zoho docs is `Bearer {access_token}` **[Doc]**; older Zoho docs use `Zoho-oauthtoken` (check
     on staging).
4. **Idempotency.** No idempotency header was found in the Books API reference **[Unconfirmed]**. Therefore:
   before creating, look up `zoho_document_map` and then `GET /invoices?reference_number=<order_number>`; create only if absent;
   store the returned id in `zoho_document_map(aggregate_id UNIQUE)`. A crash between Zoho success and our write is covered by
   the lookup on retry.
5. **Retry and failure handling.** Exponential backoff (1, 5, 15, 60 min, then hourly) on network errors, HTTP 429 and 5xx;
   respect the daily cap (stop the batch when 429 says daily limit). Validation errors (4xx, e.g. missing HSN, unknown item) go
   straight to `dead` with the Zoho message, for a human to fix data and press "retry". Cancellation events wait until the
   create event for the same aggregate is `done`.
6. **Monitoring.** Admin view listing `pending > 1 h`, `retrying`, `dead`; daily count of synced vs expected orders; alert (email via
   Phase 5) when any row is `dead` or the token refresh fails; structured log per call without PII or tokens; a weekly
   reconciliation report (our orders in period vs Zoho invoices with matching `reference_number`).
7. **Testing.** Unit tests for the payload mappers (pure functions); worker tests against a fake Zoho HTTP server; a Zoho
   **sandbox/test organisation** (Inventory help suggests keeping a test org **[Doc]**). Never against the live Zoho org or the
   live Supabase project without written approval (CLAUDE.md §3).

---

## 5. What the current code base lacks for any Zoho integration **[Repo]**
- No server runtime (no Edge Functions, no triggers, no `supabase/` before Phase 2).
- No SKU, HSN, GST rate or tax-inclusive flag on `db_products`.
- No structured state/pincode in `orders.delivery_address`; no customer GSTIN field.
- No order status machine, cancellation or `payment_status` transitions yet (Phase 3); no service completion or parts (Phase 6).
- No outbox/worker pattern yet (Phase 5).

---

## 6. Options compared

Effort: **S** ≤ 3 dev-days, **M** 1–3 weeks, **L** > 3 weeks (includes tests and staging, excludes owner/CA time).

| Option | What | Effort | Recurring cost | Main risks |
|---|---|---|---|---|
| 0. No integration | Staff keep entering online sales into Books by hand | none | current plan | Double entry, typing errors, GST mismatches, no reconciliation |
| 1. Manual CSV export | Admin page/report exports orders and service jobs for a date range in Books' import format (contacts + invoices); accountant imports | **S** | none | Import errors, still a manual step; must mark exported rows to avoid double import |
| 2. **Books only, one-way push** | §4 outbox + worker; invoices/sales receipts/payments/voids | **M** | Books Standard ₹749/mo (annual) is enough; Premium only if webhooks are ever needed | HSN/GST data quality; numbering decision; duplicate with manual entry (Q5) |
| 3. Inventory only | Stock sync with item groups | **L** | Inventory ₹999–₹7,499/mo **[3rd-party]** | Conflicts with Phase 4; needs SKUs and item creation (out of scope); oversell window |
| 4. Books + Inventory (both) | Option 2 plus option 3, same org | **L+** | Books + Inventory, or Books Elite ₹4,999/mo with add-on | All of the above; largest blast radius; two stock counts |
| 5. Alternatives | Google Sheets export/sync (the current reference); Tally export; Zoho Flow / Zapier / Pabbly no-code connector | S–M | connector subscription | No-code tools would need a Supabase service key in a third-party service; weak idempotency; still needs the outbox |

---

## 7. Recommendation

1. **Answer §1 first** (Q1, Q2, Q5, Q6, Q7 are blocking). Record the answers in the decision register (master §12).
2. **Interim (Phase 8, step 1): Option 1, CSV export (S).** Gives the accountant structured data immediately with no secrets and no new infrastructure.
3. **Target (Phase 8, step 2): Option 2, Books-only one-way push (M)** after Phases 3, 5 and 6 land, built on the same outbox/worker
   as Phase 5 notifications. Supabase stays the stock and order authority; Zoho Books becomes the accounting/GST ledger downstream.
   Books "track inventory" should be **off** for website-synced items, or the accountant must accept that Books stock is only an
   accounting figure.
4. **Do not adopt Zoho Inventory now.** Re-evaluate only if the owner confirms (Q6–Q8) that counter sales, purchases and multiple
   locations must be managed in Zoho. Even then prefer option D (split allocation) or a one-way pull with a buffer over bidirectional sync.
5. **Approvals needed:** ORCH/owner decision on Edge Functions (D5 extension), a Zoho test organisation, the Zoho admin who performs the
   OAuth grant (Q12), and the CA's HSN/GST table.

### Dependencies
| Phase | What Zoho needs from it |
|---|---|
| **3 Orders** | Status machine with a defined invoice point (Q10); `order_number` (Phase 2); `payment_status` → `paid` transition; idempotent cancellation (drives void/credit note) |
| **4 Inventory** | SKU column and `(product_id, variant_key)` key; `stock_movements` ledger; the system-of-record decision (Q7); HSN/GST attributes per product or category |
| **5 Notifications** | Outbox + worker + retry/dead-letter + monitoring pattern to reuse; alert channel for sync failures |
| 6 Service | Completed-service event, estimate totals and parts lines for service invoices |
| 7 Delivery | Dispatch/delivery events if the invoice point is dispatch; returns for credit notes |
| 10 Readiness | Staging Supabase + Zoho test org; secrets management; runbook for token revocation and re-grant |

---

## 8. Facts that remain unconfirmed
- INR prices for Zoho Inventory (official page returned USD to our fetch; INR from a reseller).
- Which current Inventory plans include webhooks; whether stock changes from adjustments/shipments can trigger webhooks.
- Whether the Books API supports an idempotency header (none found).
- Exact Books plan column mapping for webhooks/warehouses (inferred from column order on the comparison page: Free, Standard,
  Professional, Premium, Elite, Ultimate).
- Free-plan turnover eligibility; GST rates and HSN codes for each product category (CA to confirm).
- Supabase Edge Functions, Vault and `pg_cron` availability on the owner's Supabase plan (verify on staging).

## 9. Sources (all accessed 2026-11-18)
| Topic | URL | Type |
|---|---|---|
| Books API: India DC, limits, organization_id | https://www.zoho.com/books/api/v3/introduction/ | Doc |
| Books OAuth (scopes, `access_type=offline`, 1-hour token, accounts.zoho.in) | https://www.zoho.com/books/api/v3/oauth/ | Doc |
| Books invoices incl. `gst_treatment`, `place_of_supply`, `hsn_or_sac`, e-invoice push | https://www.zoho.com/books/api/v3/invoices/ | Doc |
| Books sales receipts | https://www.zoho.com/books/api/v3/sales-receipt/ | Doc |
| Books customer payments, contacts | https://www.zoho.com/books/api/v3/customer-payments/ , https://www.zoho.com/books/api/v3/contacts/ | Doc |
| Books India pricing | https://www.zoho.com/in/books/pricing/ | Doc |
| Books India plan comparison (e-invoicing, webhooks, stock tracking, API/day) | https://www.zoho.com/in/books/pricing/pricing-comparison.html | Doc |
| Inventory API: India DC, limits, concurrency | https://www.zoho.com/inventory/api/v1/introduction/ | Doc |
| Inventory item groups | https://www.zoho.com/inventory/api/v1/itemgroups/ | Doc |
| Inventory adjustments | https://www.zoho.com/inventory/api/v1/itemadjustments/ | Doc |
| Inventory pricing (served USD) | https://www.zoho.com/in/inventory/pricing/ | Doc |
| Inventory INR pricing | https://itforsme.in/pricing/zoho-inventory-india | 3rd-party |
| Books ↔ Inventory shared organisation; Inventory add-on in Books Elite/Ultimate | https://www.zoho.com/us/inventory/help/integrations/accounting-integrations.html | Doc |
| Shared database, two-way sync | https://www.zoho.com/us/books/kb/integrations/delete-an-item-inv.html | Doc |
| Physical vs accounting stock, committed stock | https://www.zoho.com/us/inventory/kb/items/stock-tracking-mode.html | Doc |
| Inventory webhooks / workflow rules | https://www.zoho.com/us/inventory/help/settings/automation.html | Doc |
| Stock-change webhook limitation | https://help.zoho.com/portal/en/community/topic/webhook-stock-changes | Community |
| OAuth token limits | https://www.zoho.com/developer/oauth/token-limits.html | Doc |
| E-invoicing applicability (B2B only, threshold) | https://einvoice.gst.gov.in/faqs | Government |
| E-invoicing ₹5 crore threshold still current (Jan 2026) | https://tallysolutions.com/gst/e-invoicing-threshold/ | 3rd-party |
