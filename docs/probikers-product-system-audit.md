# ProBikers — Product System Audit

| | |
|---|---|
| **Date** | 2026-10-27 |
| **Code inspected** | `main` at `75e9375`, plus uncommitted local changes (intro animation work) that do not touch the product system |
| **Data inspected** | `existing products backup/products_backup.json` (186 rows of `db_products`, exported 2026-10-27, left unchanged), both dealer spreadsheets, the repository's SQL and scripts |
| **Nothing was changed** | No product, database record, schema, website file or backup was created, modified or deleted for this audit. The only file written is this document. |

## How to read this document

Every finding carries one of these labels.

- **[Code]**: confirmed by reading the source (file and line given).
- **[Backup]**: confirmed from the 186-row export. It reflects the rows the site's public key could read on 2026-10-27, not necessarily every row in the database.
- **[Sheet]**: confirmed from the two spreadsheets.
- **[Unverified]**: not confirmable from the repository. It needs Supabase dashboard access, a staging run, or an answer from the business.

No secret values appear here. Environment variables are named, never quoted.

---

## 1. Summary

**What the system is.** A single-page React app that talks to Supabase **directly from the browser** with the public (anon) key. There is no server of its own. All product data lives in one table, `db_products`. Orders, stock updates, admin edits and image uploads are all done by browser code.

**The most important verified findings**

1. **Anyone can change products.** The repository schema gives the public key full read/write on `db_products`, `orders` and every other table, and on the product-image storage bucket. Admin login is a client-side check, so it protects nothing at the database level. **[Code]** (live policies **[Unverified]**)
2. **Cart IDs collide.** The cart identifies a product by a number built from adding up the characters of its ID. Across the 186 real products only 149 distinct values exist: **32 groups of products share an ID, 69 products affected**. Adding two such products merges them into one cart line, so an order and its stock deduction can go to the wrong product. **[Code + Backup]**
3. **Variants are lost in the cart.** The same hashed ID ignores size and colour, so a second size of the same product merges into the first. **[Code]**
4. **Checkout trusts the browser.** Price, total and quantity come from the client. Stock is reduced by a read-then-write from the browser, can go below real stock, is not atomic, and ignores per-variant stock. **[Code]**
5. **Orders do not record which product was bought.** Order lines store a hashed number, name, brand, image, size and price, but not the product's database ID or SKU. Reconciling orders against stock later is therefore unreliable. **[Code]**
6. **There is no SKU.** The table has no SKU column and nothing in the code uses one. Only one spreadsheet row (KB30833) has a clean item ID. **[Code, Backup, Sheet]**
7. **Test records are live.** `__TEST_PROD__` (price ₹9,999, quantity 5) and `Veloce E2E Test Bike 2026` are active and visible. **[Backup]**
8. **The spreadsheets are not import-ready.** There are two different workbooks, inconsistent headers, mostly no price or ID, free-text statuses, and columns that must never be published (what the shop paid, who sold, staff incentive). **[Sheet]**
9. **The "Enquire" and floating WhatsApp buttons use `919876543210` in 10 places**, while the home page, store section, community and rental pages use `919884057575`. One of them is wrong. **[Code]** (which is correct: **[Unverified]**)

**Recommended next step** (section 12): do not import anything yet. First agree the key (SKU) and status vocabulary with the dealer, then build a read-only comparison report between the spreadsheets and the current catalogue.

---

## 2. Architecture and data flow

```
Browser (React SPA, Vite, React Router)
  │   supabase-js with the public anon key (src/lib/supabase.ts)
  ▼
Supabase (Postgres + Storage)
  ├─ db_products ........ the catalogue (186 rows)
  ├─ orders ............. written by checkout, edited by admin
  ├─ sales .............. promotional banners
  ├─ product_queries / product_reviews ... customer questions and reviews
  ├─ service_requests, community_events, enquiries, profiles, admin_activity_logs
  └─ Storage bucket "product-images" ... used by the admin uploader
EmailJS (browser-side) ... enquiry and reply emails only; nothing for orders
```

**Product data flow**

| Step | What happens | Where |
|---|---|---|
| Create / edit | An admin fills the form; the browser inserts or updates `db_products` | `ProductsManagement.tsx:453-490` |
| Customers browse | Each page runs its own `select("*")` on `db_products` with `is_active = true` and filters in the browser | see section 4 |
| Detail page | Loads one row by `id` | `DBProductPage.tsx:93-98` |
| Add to cart | Stored in React memory only (lost on refresh) | `CartContext.tsx:29` |
| Order | Browser inserts an `orders` row, then reduces `db_products.stock_quantity` one product at a time | `CheckoutModal.tsx:99-131` |

**Legacy code still present.** `src/data/bikes.ts` and `src/data/products.ts` now export **empty arrays** (`bikes.ts:718` says hardcoded bikes were removed; `products.ts:25`). Several places still merge or filter these empty lists:
- `Shop.tsx` merges them into its list; harmless but dead.
- `NewArrivalsGrid.tsx` and `HotDealsGrid.tsx` read them and would show nothing, but are not used anywhere (only `FeaturedGear` is on the home page, `Index.tsx:38`).
- **The header's bike mega-menu previews are built from the empty list** (`Header.tsx:60-93`), so category hover previews are empty. **[Code]**; how that looks on screen was not run.
- `ARCHITECTURE.md` and `hardcoded-products-audit.md` still describe the old hardcoded catalogue and are out of date.

---

## 3. The product record (`db_products`)

The repository defines the table in `supabase_schema.sql:28-48`. The live export contains exactly these 19 columns, no more and no fewer **[Backup]**; the live column types and constraints themselves **[Unverified]** (reading them needs an admin key).

| Column | Type (repo schema) | Purpose and how the app uses it | Observed in the 186 rows |
|---|---|---|---|
| `id` | uuid, primary key | Row identity; used in URLs (`/db-product/:id`), cart, reviews, queries | 186 unique |
| `name` | text, required | Title everywhere; colour is often written into the name, e.g. "(Phoenix Yellow)"; search and brand detection read it | 1 name has a trailing space (`"Argon 18 SUM "`) |
| `brand` | text, required | Brand filter and card line. For some bikes it holds the **distributor**, not the brand (Ensign Sports IGL for Cannondale; Extreme Adventure Sports for Merida; Ciclo Essentials for Marin; Unique Innovations for Wilier) | 63 distinct values; `Token` and `TOKEN` both exist |
| `category` | text, required | Free text; drives category pages and filters | 24 values; mixes admin-menu keys (`race-road`, `mtb`) with others (`road`, `road-helmets`, `bar-tape`, `TestCat`) |
| `type` | text, required | `bike`, `apparel`, `accessory` or `component`; selects the page and card style | 149 accessory, 24 bike, 12 apparel, 1 component |
| `price` | numeric, **required** | Selling price in ₹ | ₹599 to ₹8,65,799; none zero |
| `original_price` | numeric | Pre-discount price (strike-through) | 11 rows; 1 equals the price |
| `description` | text | Detail page text | 3 empty |
| `images` | text[] | Image URLs; first is the card image | 72 rows with none, 87 with one, 27 with two or more. **Every URL is third-party**; none point to the Supabase bucket |
| `specifications` | jsonb | Free key/value spec table on the detail page; `Key Features` is split on `|` | 151 distinct keys; 8 rows empty. Keys used on 148 rows are mostly "Key Features" |
| `stock_quantity` | integer, default 0 | Units on hand | 15 zero; 147 between 1 and 5 |
| `stock_status` | text | Display label and the only thing the detail page uses for availability when there is no `variant_stock` | `Limited Stock` 118, `In Stock` 42, `Out of Stock` 13, `1 left` 10, `3 left` 2, `2 left` 1 |
| `tag` | text | Badge **and** a filter key (`Pre-Owned`, `Sale`, `Triathlon`…); doubles as product sub-type | 43 distinct values; no `Pre-Owned` tag exists |
| `size` | text | Display; split on ` / ` into size buttons | Free text: `M`, `51cm`, `49`, `M (55–59 cm)`, `2100 × 32 mm`, `M / XS / S`, `Universal` |
| `color` | text | Display; split on ` / ` into colour buttons | Empty for 22 of 24 bikes (colour sits in the name); free text elsewhere |
| `variant_stock` | jsonb, default `{}` | Per size/colour counts, keyed `"S / Black"`, `"43 / White"` | 16 rows have it; 2 have a total that disagrees with `stock_quantity` |
| `is_active` | boolean, default true | Hides a product from listings | All 186 true |
| `on_sale` | boolean, default false | "SALE" badge | 4 true; 6 products have `original_price > price` but `on_sale` false |
| `created_at` | timestamptz | Default list order (newest first) | 2026-06-24 to 2026-09-04 |

**Constraints.** Apart from the primary key and `NOT NULL` on name, brand, category, type and price, the repository defines **no** CHECK, UNIQUE, index or trigger on `db_products`. Nothing in the database prevents a duplicate product, a negative stock or an invalid status. **[Code]** (live: **[Unverified]**)

**Fields people ask about that do not exist**

| Wanted | Reality |
|---|---|
| **SKU / item ID** | No column. The code never reads or writes one. (`specifications` could hold it, but no existing product does: the only SKU-like keys are `Model` and `Code`.) |
| **Model** | No column; the model is part of `name`. `getProductBrand()` guesses the brand from the name text. |
| **Wheel size / frame material** | No column; they exist only as loose spec keys (`Wheel Size` on 18 rows, `Frame Material` on 18). |
| **Cost, supplier, dealer link** | None. Good: the public table should not hold them. |

---

## 4. How products are shown to customers

| Page / component | Source query | Notable behaviour |
|---|---|---|
| `/shop`, `/shop/:category`, `/pre-owned` (`Shop.tsx`) | `db_products`, `is_active = true`, newest first (`:121-126`) | With **no search text, only bikes are listed** (`:254`). Other types appear via category or search. 9 per page (`:442`). A fake 800 ms loading delay (`:173`). |
| `/components`, `/apparels`, `/accessories` (`CategoryListingPage.tsx`) | `is_active = true` and the page's `type` (`:346-353`) | Availability filter exists on this page. |
| `/sales` (`SalesPage.tsx`) | all active products plus active `sales` banners (`:52-65`) | Sale logic reads `tag`, `original_price` and the name. |
| `/brand/:slug` (`BrandGallery.tsx`) | active bikes (`:58-72`) | Brand is **re-derived from the product name** by `getProductBrand()`, not from `brand`. |
| Home "Featured gear" (`FeaturedGear.tsx`) | latest active bikes, topped up with other types (`:26-37`) | The only live home-page product block. |
| `/db-product/:id` (`DBProductPage.tsx`) | one row by `id` (`:93-98`) | **Does not check `is_active`**, so a hidden product is reachable by its link. "Similar products" (`:105-111`) also ignores `is_active`, so hidden products can appear there. |
| `/product/:id` and `/product/{component,apparel,accessory}/:id` | `ProductPage.tsx`, `ApparelAccessoryPage.tsx` | Older pages; `ProductPage` falls back to `db_products` for non-static ids. Not traced further. |

**Cards** (`DbProductCard.tsx`): image (first valid URL; tolerates arrays, JSON strings and Postgres literals), name, price, SALE and stock badges, a computed "from Rs. X/mo" EMI for bikes (`price / 8.496`, a hardcoded factor), and a placeholder when there is no image. **Detail page**: gallery, size and colour buttons, quantity, specs table, reviews and questions, sold-out handling.

---

## 5. Search, filtering and sorting

**Search** (`src/lib/search.ts`): scores name (weight 12), brand (10), category and type, colour, size, tag, description and the **values** of `specifications` (weight 1) with exact, substring and fuzzy-bigram matching (similarity ≥ 0.55). Tested by 8 unit tests that pass.
- A product matches if **any one** word of the query matches (OR, not AND), so a multi-word search is loose.
- A SKU stored in `specifications` would be findable (it is a spec value), but weakly.
- There is no product-code field to search by.

**Filters on `/shop`** (`Shop.tsx:259-318`): category (long hand-written rules per category), brand, price slider, wheel size, colour, frame material, sale.

**Verified filter defects**
- **The price slider's range is fixed at ₹0 to ₹4,50,000** (`:101`, `:552`). The Trek Speed Concept SLR 7 at **₹8,65,799 is hidden by default and can never be selected**. It is the only bike above the limit. **[Code + Backup]**
- **Frame-material filter reads `item.frameMaterial`** (`:302`). Database products do not have that field (the value sits in `specifications`), so choosing it **removes every database product** (confirmed by tests F38/F39). The wheel-size filter has the same flaw in code, but no control for it appears on the page, so shoppers cannot reach it. **[Code + tested]**
- The colour filter looks at `color` or the name; bikes have no `color`, so it works only because the name contains the colour. **[Code + Backup]**
- `/pre-owned` and the "Pre-Owned" category match `tag === "Pre-Owned"` or "used" in the name/description (`:241`). The catalogue has **no Pre-Owned tag**, so this page shows nothing from the database today. **[Code + Backup]**

**Sorting** (`:322-336`): price low/high works. "Newest" sorts by a numeric `id` (`:334`), but database ids are UUIDs, so it does nothing beyond the query's own newest-first order. "Best selling" sorts by a `reviews` field that database products do not have, so it does nothing. **[Code]**

---

## 6. Availability and stock

Three independent fields describe stock, and nothing keeps them in step except two pieces of browser code.

| Field | Written by | Read by |
|---|---|---|
| `stock_quantity` | admin form; checkout (subtracts) | admin list; checkout |
| `stock_status` | admin form (auto-derived from quantity in the form, `ProductsManagement.tsx:245-278`); checkout (re-derives: 0 = Out of Stock, ≤5 = Limited Stock, else In Stock) | card and detail badges; detail "sold out" test |
| `variant_stock` | admin form (per size/colour; also sets the total and status, `:1020-1038`) | detail page size/colour availability |

**Rules the customer pages actually apply**
- No `variant_stock`: a product can be bought unless `stock_status === "Out of Stock"`. **`stock_quantity` is not consulted** (`DBProductPage.tsx:152-156`).
- With `variant_stock`: the chosen size/colour must have a count above zero (`:124-165`).
- "Arriving Soon" and "Available on Order" change the button to "Reserve Now" but are otherwise treated as in stock.
- The quantity picker has **no upper limit** (`:445-452`).

**Consistency in live data [Backup]**
- Two rows contradict themselves: `Veloce E2E Test Bike 2026` is "In Stock" with quantity 0; `Trek Dual Sport 3 Gen 5` is "Limited Stock" with quantity 0.
- The labels `1 left` / `2 left` / `3 left` are hand-set text and are overwritten the next time an order is placed.
- 2 variant products have `variant_stock` totals that differ from `stock_quantity`.
- 13 of 24 bikes are out of stock; they are still listed.

---

## 7. Cart, checkout and the stock update

1. **Add to cart** (`DBProductPage.tsx:231-246`): builds a cart line with `id = hashId(product.id)`, the selected size/colour, price and `dbProductId`. "Buy Now" calls the same function (it opens the cart; it is not an express checkout).
2. **Cart** (`CartContext.tsx:31-39`): finds an existing line by that numeric `id` and adds 1.
3. **Checkout** (`CheckoutModal.tsx:60-133`): requires name, phone (≥ 10 characters) and address; builds the order from the cart, **taking each price from the cart** (`:20-24`, falling back to empty static lists, then to 0); sets `payment_method` to `cod` or `upi` (a label; no payment is taken); inserts the `orders` row with status `order placed`.
4. **Stock** (`:111-128`): for each cart line with a `dbProductId`, reads `stock_quantity`, computes `max(0, qty - ordered)`, writes back quantity and a derived status. Errors on these calls are not checked.
5. **Afterwards**: success screen and the cart is cleared. No email, no receipt, no check that the write succeeded.

**Verified defects in this path**
- **ID collision (critical).** `hashId` is the sum of the character codes of the UUID, modulo 900,000, plus 100,000 (`DBProductPage.tsx:19-20`). Against the 186 real ids it yields only **149 distinct values between 102,062 and 102,707**. 32 groups of products collide (69 products). Examples from the data: *Merida Reacto 4000* collides with *Clug Hybrid Bike Mount (L)*; *TRENTA MIPS Helmet* with *All Road MIPS Helmet (Blue)*. Adding both leaves **one** line (first product's name, `dbProductId` and price) with quantity 2, so the order and the stock deduction hit the wrong product. **[Code + Backup]**
- **Variant merge.** Size and colour are not part of the cart id, so the same product in two sizes becomes one line with quantity 2 and the first size. **[Code]**
- **Overselling.** The quantity is unlimited, stock is clamped at 0 instead of rejecting the order, and two customers ordering the last unit at the same moment both succeed (read-then-write). **[Code]**
- **`variant_stock` is never reduced**, so a sold-out size can stay purchasable and the totals drift apart. **[Code]**
- **Order lines carry no product reference** (`:73-87`): `id` is the hash, not the UUID. **[Code]**
- **Price tampering.** The price and total come from the browser and are stored as is. **[Code]**
- **Inactive or deleted products** can still be ordered if they are already in the cart; nothing re-checks the product at checkout. **[Code]**
- **"Enquire Now" uses `wa.me/919876543210`** (`DBProductPage.tsx:488`; 10 places in total, including the floating WhatsApp button), while the home-page hero and contact cards, store section, community constants and `RentalBikes.tsx:18` use `919884057575`. **[Code]**

---

## 8. Admin product management

Admin sign-in compares the typed email and password with two environment values that are **compiled into the public JavaScript bundle**, then sets a browser `sessionStorage` flag that the dashboard checks (`AdminLogin.tsx:7-36`, `AdminDashboard.tsx:63`). **[Code]** (the credentials were confirmed present in a local build in the earlier status report). Supabase itself never learns who the admin is, so database access is governed only by the public policies.

**Product screen** (`ProductsManagement.tsx`): list with search and type filter, create/edit form, delete, image upload, activity log.

| Function | Behaviour | Gap |
|---|---|---|
| Create | Inserts one row (`:484`) | No duplicate check (name, SKU or anything) |
| Edit | `update(payload).eq("id")` with **every field from the form** (`:477`) | The form holds values read earlier. Saving it overwrites stock changed by an order in the meantime (last write wins). |
| Delete | Hard delete after a browser `confirm` (`:506`) | No soft delete or archive; `is_active` exists but delete does not use it. The backup now exists only because of the separate export. |
| Validation | Requires name, brand, category and **price > 0** (`:446`) | No format or range checks; no SKU; **a product cannot be saved without a price**, so an unpriced draft cannot be created through the admin (and the table also forbids a null price) |
| Category | A `<select>` of fixed keys per type (`:719-737`) | The live data uses keys not in that list (`road`, `road-helmets`, `bar-tape`, `mounts`…). How the form behaves when editing such a row was not run **[Unverified]**. |
| Stock | Quantity, status and a per-variant grid that recomputes the total | Status text is free to contradict quantity (`:992-1000`) |
| Images | File upload with canvas compression, or paste a URL (`upload.ts`) | If storage is slow or missing, the code **silently stores the image as a base64 string inside the product row** (`upload.ts:126-170`). No live row uses this today **[Backup]**, but it would bloat every listing query. |
| Sale | `on_sale` is set true when `original_price > price` (`:472`) | 6 live rows have a discount but `on_sale` false: they were not saved through this path |
| Audit trail | `admin_activity_logs` records create/update/delete | The log table is also publicly writable, so entries can be forged or erased |

**Scripts** (`scripts/*.mjs`): about a dozen seed, scrape and clean-up scripts write to `db_products` directly (`seed-*.mjs`, `update-accessory-images.mjs`, `cleanup-duplicates.mjs`, `migrate-to-supabase.mjs`…). **16 of them embed the project's public anon key**, and 2 older ones embed a key for a **different Supabase project**. No service-role key is present in tracked files. **[Code]** Re-running a seed script could duplicate or overwrite catalogue rows; they have no duplicate protection that I verified.

---

## 9. Validation, permissions and security controls

| Control | State | Evidence |
|---|---|---|
| Row-level security | Enabled, but the policies for `db_products`, `orders`, `enquiries`, `sales`, `product_queries`, `product_reviews`, `service_requests`, `community_events` and `admin_activity_logs` are `FOR ALL USING (true) WITH CHECK (true)`: **full public access** | `supabase_schema.sql:22,54,76,100,123,146,200,225,269` **[Code]**; live policies **[Unverified]** |
| Storage | Public read, insert, **update and delete** on `product-images` | `supabase_schema.sql:243-252`, repeated in the admin screen's setup SQL |
| Only `profiles` | Properly restricted to the owner (`auth.uid() = id`) | `supabase_schema.sql:163-169` |
| Admin authentication | Client-side only; credentials in the bundle | see section 8 |
| Server-side validation | None. No server code, no database constraints, no triggers | `supabase_schema.sql` |
| Secrets | The `.env` file was committed in 2026-02 and 2026-07 history before being untracked | commits `1228531`, `976d305`, `8ec79db` |
| Customer data exposure | `orders` (name, phone, address) is readable by anyone with the public key | policy above |

**Practical meaning:** if the live policies match these files, nothing stops anyone who holds the site's public key from editing prices, deleting products, reading orders or replacing images. That key is in the page source and in 16 committed scripts. The live policies could differ from the repository; checking them is the first task before any data work.

---

## 10. Data-quality findings from the backup

| Finding | Count / detail |
|---|---|
| Test or placeholder records live | `__TEST_PROD__` (TestBrand, `TestCat`, ₹9,999, qty 5, image `example.com`); `Veloce E2E Test Bike 2026` (qty 0 but "In Stock") |
| Products with no image | 72 of 186 (39%) |
| Images that are not product photos | 4 rows use Google search thumbnails (`encrypted-tbn*.gstatic.com`), 1 uses `localhost:5173`, 1 uses `example.com` (the test row), 1 an Unsplash stock photo |
| Third-party image hotlinking | all images point to other sites (Shopify CDNs 115, `cdn.shopaccino.com` 12, `flr.shoes` 10, and others). Rights and link stability are unknown. |
| Distributor stored as brand | 7 bikes (Ensign Sports IGL ×3, Extreme Adventure Sports ×2, Ciclo Essentials, Unique Innovations) |
| Inconsistent sizes | `M`, `51cm`, `49`, `M/L`, `M / XS / S`, `3XS`, empty string, `M (55–59 cm)` |
| Bikes without `color` | 22 of 24 (colour is in the name); only `Argon 18 SUM` and one `Trek Marlin 4 Gen 3` have one |
| Name whitespace / duplicate brand case | 1 name with a trailing space; `Token` / `TOKEN` |
| Sale flag mismatches | 6 discounted but not flagged; 1 `original_price` equal to the price |
| Stock label mismatches | 2 (section 6) |
| Duplicate normalised names | none |

---

## 11. Defect and risk register

### Confirmed (verified in code, and in data where noted)

| # | Severity | Defect | Section |
|---|---|---|---|
| C1 | Critical | Public read/write on products, orders and storage in the repository schema; admin gate is client-side | 8, 9 |
| C2 | Critical | Cart ID collision: 32 groups / 69 products can be merged into the wrong product | 7 |
| C3 | High | Cart ignores size/colour, so variants merge | 7 |
| C4 | High | Order totals, prices and stock changes are client-controlled; stock deduction non-atomic, uncapped, variant-blind | 7 |
| C5 | High | Order lines have no product ID or SKU | 7 |
| C6 | High | Detail page, similar-products and cart do not respect `is_active` | 4, 7 |
| C7 | High | Admin edit can overwrite newer stock with older form values | 8 |
| C8 | Medium | Test products visible to customers | 10 |
| C9 | Medium | Price slider hides the ₹8,65,799 bike and cannot select above ₹4,50,000 | 5 |
| C10 | Medium | Frame-material filter removes every database product (wheel-size has no control on the page) | 5 |
| C11 | Medium | `/pre-owned` shows nothing (no Pre-Owned tag) | 5 |
| C12 | Medium | Two WhatsApp numbers; the one on every product "Enquire" button and the floating WhatsApp button looks like a placeholder | 7 |
| C13 | Medium | Hard delete only; no archive | 8 |
| C14 | Medium | Unpriced draft impossible (price required in the admin and in the table) | 8 |
| C15 | Low | "Newest" and "Best selling" sorts do nothing for database products | 5 |
| C16 | Low | Header mega-menu bike previews read an empty static list | 2 |
| C17 | Low | 72 products without images; 9 with unusable image URLs | 10 |
| C18 | Low | Admin category list does not match live category keys | 8 |
| C19 | Low | `ARCHITECTURE.md` describes a hardcoded catalogue that no longer exists | 2 |

### Suspected or unverified

- **U1** Live RLS policies, constraints and indexes may differ from the repository files. Needs the Supabase dashboard.
- **U2** The public-key export may not be every row: rows hidden by live policy would be missing.
- **U3** Whether the admin edit form displays rows whose category is not in its menu correctly.
- **U4** Whether anything beyond the scripts writes duplicate products (no live write was tested).
- **U5** Which WhatsApp number is the store's (`919884057575` appears on the home page).
- **U6** Behaviour of the legacy `/product/*` pages was not exercised.

### Missing functionality (for the stated goal of dealer stock sync)

SKU/item ID; an import or sync path; reconciliation or discrepancy report; stock movement history; order-to-product link; soft delete or "draft" state that is safe; product validation and duplicate prevention; server-side order and stock handling.

---

## 12. Importing and reconciling the dealer's spreadsheets

### What the spreadsheets actually contain [Sheet]

There are **two different workbooks**, not one:

| File | Sheets and bike rows |
|---|---|
| `data/Bikes Stock List.xlsx` | Used Bike 19 · Road Bike 65 · Hybrid Bike 35 · MTB 4 · Kids 1 |
| `Probikers Bikes Stock List.xlsx` (repo root, tracked in Git) | Pre-owned 38 · Clearance 13 · Road in stock 74 · Hybrid in stock 49 · Mountain in stock 14 · Kids 6 |

Together **318 bike rows**, **168 distinct brand + model combinations**, **44 of which appear in both files**. 163 rows have a status containing "in stock".

- **No usable key.** The first column is headed `Item ID`, `SKU`, `\`, `t` or `Column 1`. It is blank for nearly every row and sometimes holds notes ("Clearance", "ANDHA SHOWROOM"). The only clean dealer ID in the `data/` workbook is `KB30833`. The root workbook's "SKU" column has 15 values that look like manufacturer or serial codes (`3PIA500003458`, `WC090009948V`). One value, `tygg`, is not a code.
- **Prices are mostly absent.** MRP/Price is filled on only 19 road rows, 2 hybrid rows and the 13 Clearance rows. Pre-owned sheets have "Sold for" instead.
- **Status is free text**: `In stock`, `IN BOX`, `In Box`, `Available`, `Sold`, `Sold out`, `Advance booked`, `Sparingly Used bike`, plus the literal header word `Status` repeated inside data. What "IN BOX" and "Advance booked" mean for availability is a business question.
- **Sizes and colours are inconsistent**: `51.5`, `20.0`, `24"`, `S/M`, `M/L`; colours with typos (`Balck`, `Blk / Green`).
- **Sensitive columns that must never be published**: `Bought for`, `Sold for`, `SOLD BY`, `Incentive`, `PAID`, `Date Sold`. `db_products` is publicly readable, so any of these copied into a product field or a spec would be exposed.
- **Sold rows** (Sold, Sold out) are history, not stock.
- **Overlap with the catalogue**: of the 24 bikes in `db_products`, a loose brand-and-model match finds a plausible spreadsheet counterpart for **15**. None was found for 9, which include the 2 test rows, *Cannondale SuperSix EVO 3*, *Marin Sky Trail*, *Marin Rift Zone 1*, *Wilier GTR Team Ultegra*, *Polygon Path 3*, *Avanti Giro F2* and *Trek Dual Sport 3*. These matches are approximate and prove nothing about quantities.

### Recommended approach (a proposal; nothing here has been started)

**Principle: reconcile first, write last, and only with approval.** Nothing in the current app needs to change to do the first four steps.

1. **Confirm the rules with the dealer / owner** (blocking):
   - What is the **key**? Item ID for every unit, or SKU per model with a quantity? (Today there is no usable key in the sheets.)
   - Which workbook is the current source of truth, and who maintains it?
   - Meaning of `IN BOX`, `Advance booked`, `Sparingly Used bike`; whether `Sold` rows stay out of the shop.
   - Which price applies (MRP, selling, clearance) and who supplies missing prices.
   - Whether the dealer's colour names (e.g. "Cream") are official.
2. **Build a read-only comparison report** (a script that reads both workbooks and the backup, writes a CSV/Markdown report, and touches no database): for each spreadsheet bike, `match / probable match / no match / duplicate between files`; for each catalogue bike, `has stock row / none`; plus quantity, status and size differences. A human reviews it. This is safe to do now.
3. **Normalise in a staging area, not in `db_products`**: a reviewed CSV (or a separate staging table created with approval) holding only an **allow-list of columns**: dealer ID, brand, model, size, colour, groupset, status, price. The sensitive columns above are dropped at this step, not later.
4. **Define the mapping** (to be approved):

   | Spreadsheet | `db_products` |
   |---|---|
   | Item ID / SKU | new `sku` (see step 5); until then `specifications.SKU`, as already prototyped for KB30833 |
   | Brand column | `brand`; keep the distributor in a spec (e.g. `Distributor`) or as already done for Cannondale, but decide one rule |
   | Bike Model (+ colour) | `name` in the existing form "Brand Model (Colour)" |
   | Size | `size`, normalised to one format (e.g. `51cm` or `M`) |
   | Colour | the name suffix; `color` stays null for bikes (current convention) |
   | Group Set | `specifications.Groupset` |
   | Status | `stock_status` and `stock_quantity` using one approved vocabulary |
   | Price | `price` only when supplied; never invented |

5. **Schema support (needs explicit approval; not done)**: add a `sku` column with a **unique** index so a re-run can never create a duplicate, and consider a CHECK on non-negative stock. Until then, duplicate prevention must be done in the import script by matching on `specifications.SKU`, as `scripts/add-kb30833.mjs` does for one product.
6. **Fix the blockers before bulk data goes in** (they would amplify at scale):
   - the cart ID (use the product UUID plus size/colour);
   - make the detail page, similar products and checkout respect `is_active`, so unpriced or unreviewed rows can be kept hidden safely;
   - remove the two test products;
   - lock down the database policies and admin access.
7. **Import in small batches, idempotently**, update-or-insert by key, with a dry-run diff shown first, an `is_active = false` initial state, a fresh export before each batch (the existing `existing products backup/export-products.mjs` does this), and a rollback by restoring the affected rows from that export.
8. **Reconcile continuously**: because the shop reduces stock on every order while the dealer's sheet changes by hand, decide the direction of truth per field (the sheet for dealer stock and status; the shop for orders in flight) and run the comparison report on a schedule.

**Do not**: copy cost, incentive or staff columns anywhere public; import `Sold` rows as stock; import rows without a confirmed key or price as visible products; run the old `seed-*.mjs` scripts for this; or rely on name matching alone to decide what already exists.

**Worked example (KB30833)**: the repo already has a prototype payload and a duplicate check for the one bike with a clean ID. It cannot be inserted as visible today because the table requires a price and the spreadsheet has none; it is a good test case for steps 1–5.

---

## 13. Recommended next step

**Confirm live database access rules and agree the key/status rules, then produce the read-only comparison report.** In order:

1. Export the live policies, constraints and storage rules from the Supabase dashboard (resolves U1 and U2); fix the public write access first, because every later step depends on it.
2. Get the dealer's answers to the step-1 questions in section 12.
3. Build the read-only comparison report (section 12, step 2) and review it together.

No implementation has been started, and no product or database change has been made.

---

## Appendix A. Files and data inspected

**Database and configuration:** `supabase_schema.sql`, `scripts/migration.sql`, `scripts/setup-storage.sql`, `src/lib/supabase.ts`, `.env.example` (names only; `.env` was read only to compare values and is not reproduced), `vercel.json`, `package.json`.

**Customer-facing:** `src/pages/Shop.tsx`, `DBProductPage.tsx`, `CategoryListingPage.tsx`, `SalesPage.tsx`, `BrandGallery.tsx`, `ProductPage.tsx`, `ApparelAccessoryPage.tsx` (queries only), `src/components/DbProductCard.tsx`, `Header.tsx`, `home/FeaturedGear.tsx`, `home/NewArrivalsGrid.tsx`, `home/HotDealsGrid.tsx`, `src/lib/search.ts`, `src/lib/utils.ts` (`getProductBrand`), `src/data/bikes.ts`, `src/data/products.ts`.

**Cart, checkout, auth:** `src/contexts/CartContext.tsx`, `src/components/CheckoutModal.tsx`, `src/pages/AdminLogin.tsx`, `src/pages/AdminDashboard.tsx`.

**Admin:** `src/components/admin/ProductsManagement.tsx`, `SalesManagement.tsx` (queries), `src/lib/upload.ts`, `src/lib/activityLogger.ts`.

**Scripts:** every file in `scripts/` and `scratch/` scanned for credentials and for writes to `db_products` (no values reproduced).

**Data:** `existing products backup/products_backup.json` and `db_products_columns_observed.json` (read only); `data/Bikes Stock List.xlsx` and `Probikers Bikes Stock List.xlsx` (copied to a temporary folder for parsing; originals untouched).

**Documentation:** `ARCHITECTURE.md`, `README.md`, `TODO.md`, `hardcoded-products-audit.md`, `PRODUCT_CATEGORIES.md`.

## Appendix B. Limitations

- **No dashboard access.** Live RLS policies, constraints, indexes, triggers, storage rules and backups were not inspected. Statements about permissions rest on the repository's SQL and on the fact that the public key could read the table.
- **No live writes or test orders.** Checkout, admin save, delete and upload were read, not run, so their runtime behaviour is **[Unverified]** beyond what the code shows.
- **The backup is a public-key snapshot.** It may omit rows hidden by live policy, and it reflects 2026-10-27 only.
- **Spreadsheet matching is approximate.** The overlap figures come from a loose word match, not from keys.
- **Browser behaviour** of some pages (Header menu previews, admin editing of unlisted categories, legacy `/product/*` pages) was not exercised.
- **Scope.** Only the product system was audited. Orders, services, community and the intro animation are covered elsewhere or not at all.
