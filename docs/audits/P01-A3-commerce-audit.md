# P01-A3-T01: E-commerce workflow audit

Author: Agent3. Base commit: 616f52d (branch `agent3/P01-A3-T01-commerce-audit`). Date: 2026-11-18.
Method: static code reading only. No live Supabase access, no scripts run, no dev server.
Labels: **Verified** = seen in code at the cited file:line. **Suspected** = depends on live database state or an external account that was not inspected.

Scope notes: payment gateway implementation and catalogue population are out of scope. The gateway appears only as a future integration point (section 5).
Live RLS state is unknown. The repository schema (`supabase_schema.sql`) grants `FOR ALL USING (true) WITH CHECK (true)` on every business table (lines 22, 54, 76, 100, 123, 146, 200, 225, 269). Every "risk" below assumes the live policies match the repository. This is **Suspected** until the live policies are exported.

---

## 1. Workflow sequences

### 1.1 Add to cart, checkout, order insert, stock deduction

1. Product page builds a cart line.
   - DB product: `DBProductPage.tsx:232-247` (`handleAddToCart`). The id is `hashId(product.id)` (`DBProductPage.tsx:19-20`). `price: product.price` is copied from the product row at that moment (`:242`). `dbProductId: product.id` (`:243`).
   - Legacy DB-as-bike page: `ProductPage.tsx:236-253`. Here `dbProductId` is set only when `!staticBike` (`:246`).
   - Apparel/static page: `ApparelAccessoryPage.tsx:79-92`. It sets no `price` and no `dbProductId`, so the price falls back to static data in `CheckoutModal.tsx:20-24`.
2. Quantity above 1 is applied by `setTimeout(() => updateQuantity(numId, quantity), 50)` (`DBProductPage.tsx:245-247`). The page selector has no upper bound (`DBProductPage.tsx:454`).
3. `CartContext.addItem` (`CartContext.tsx:32-41`) matches an existing line by `id` only (`:34`). The cart is `useState([])` (`:29`), so it is memory-only.
4. `CartDrawer.tsx:94-128` lists lines and the +/- buttons (`updateQuantity`, `CartContext.tsx:47-53`, no maximum). **The drawer shows no prices and no total.**
5. "Place Order" (`CartDrawer.tsx:143-157`):
   - If there is no user, it navigates to `/auth?redirect=/shop`.
   - Otherwise it opens `CheckoutModal`.
6. `CheckoutModal.tsx`:
   - `getItemPrice` (`:20-24`) uses `item.price`, then a static bike price, then a static product price, then `0`.
   - `total` is summed in the browser (`:41-44`).
   - Validation (`:62-69`): name, phone and address must be non-empty, and phone length must be at least 10 (the input has `maxLength=10`, `:236`). There is no numeric check on the phone and no email validation beyond the input type.
7. Order insert (`:73-99`):
   - The payload carries `customer_*`, `delivery_address`, `items` (jsonb, with prices), `total_amount`, `payment_method`, `order_status: "order placed"`, and `user_id` if logged in (`:87-97`).
   - It calls `supabase.from("orders").insert([orderPayload])` (`:99`).
   - If the error is `42703` or mentions `user_id`, it retries without `user_id` (`:101-106`). The order then has no owner.
8. On insert error: a toast only (`:108-109`). The cart is kept.
9. On insert success, stock deduction runs per cart line that has a `dbProductId` (`:111-128`):
   - `select stock_quantity` (`:114-118`).
   - `newQty = max(0, stock_quantity - qty)` (`:120`).
   - Status is derived in the browser: 0 gives "Out of Stock", 5 or fewer gives "Limited Stock", otherwise "In Stock" (`:121-122`).
   - `update({stock_quantity, stock_status})` (`:123-126`).
   - **No error is checked on the select or the update.** The loop is sequential and non-transactional.
10. `setSuccess(true)` and `clearCart()` (`:129-130`). The success screen shows name and payment method only. There is no order id and no email (`:159-170`).
11. UPI: the modal shows a hardcoded `probikers@upi` and the text "Pay and mention your order" (`:297-303`). No payment reference is captured.

### 1.2 Admin order status changes

1. Admin gate: client-side env credentials plus a `sessionStorage` flag (`AdminLogin.tsx:7-8,34`; `AdminDashboard.tsx:63-64`). All admin writes use the same anon-key client.
2. `OrdersManagement.tsx:20-29` selects all rows from `orders` (`select("*")`).
3. Status `<select>` at `:198-206` offers four values: order placed, ready for dispatch, out for delivery, delivered. There is no cancelled value.
4. `updateOrderStatus` (`:31-47`): `update({order_status}).eq("id")`. There is no transition validation, so delivered can be set back to placed. There is no check that the row existed or was affected.
5. On success: a toast, then `logAdminActivity("UPDATE_ORDER", ...)` (`:42`), then local state is updated.
6. `logAdminActivity` (`activityLogger.ts:11-41`) inserts into `admin_activity_logs` with `admin_email` taken from `VITE_ADMIN_EMAIL` (a constant, not a real identity). If the insert fails it silently falls back to `localStorage` (`:28-40`).
7. Legacy status `to_be_delivered` is mapped to "order placed" in the filter and the select (`:52, 60, 200`). `UserDashboard.tsx:21-45` does the same.
8. The customer sees the status on `UserDashboard.tsx:197` (`getOrderStatusInfo`). There is no notification when the status changes.

### 1.3 Service booking, admin status, user tracker

1. `BikeServicing.tsx` lists packages from `src/data/services.ts` (static: 500 to 5000 INR). `handlePackageSelect` navigates to `/servicing/schedule?package=<id>` (`BikeServicing.tsx:40`).
2. `ScheduleAppointment.tsx` holds the date, slot and options:
   - `BookingCalendar.tsx:158` disables weekends and past dates.
   - `TimeSlotSelector.tsx:20-24` has five hardcoded slots, all `available: true`. There is no capacity or double-booking check.
   - `grandTotal = package.price + 299 (pickup) + 199 (priority)` (`ScheduleAppointment.tsx:80-83`, computed in the browser).
3. `ServiceRequestForm` collects name, email, phone, bike details and a problem description (required fields, `ServiceRequestForm.tsx:92`). It pre-fills email and name from `AuthContext` and `profiles` (`:40-65`). **A login is not required to submit.**
4. `handleServiceRequestSubmit` (`ScheduleAppointment.tsx:93-151`):
   - Uploads photos and the invoice (`:109-119`). `upload.ts:166-181` falls back to a base64 `data:` URL if storage fails or times out at 20 s.
   - Inserts into `service_requests` (`:137`) with `total_price: grandTotal`, `status: "received"`, `service_date: selectedDate.toLocaleDateString()` (a locale-dependent string, not a date), and `customer_email` as typed.
   - **There is no `user_id`, no admin email, and no customer confirmation email.**
   - The success modal auto-redirects after 6 s (`:70-76`).
5. A WhatsApp alternative builds a `wa.me` message (`ScheduleAppointment.tsx:157-175`). It is not persisted.
6. Admin: `ServicesManagement.tsx:50-66` loads all rows. The status dropdown (`:437-447`) has 7 values (`STATUS_OPTIONS` `:28-36`). `updateStatus` (`:94-117`) updates the row and logs the activity. Deny and Mark Done are shortcuts to `denied` / `delivered` (`:116-123`). The deny has a `confirm()` and no reason field.
7. User tracker: `UserDashboard.tsx:84-88` loads `service_requests` **by `customer_email` equality** (case-sensitive). `:325` renders `ServiceStatusTracker`, which maps the status to stages (`ServiceStatusTracker.tsx:27-34`). Anyone who books with another person's email can show or hide data under that email. Conversely, a user who typed a different email never sees the booking.

### 1.4 Sale pricing

1. Admin picks a product in `SalesManagement.tsx` (live search `:60-80`), enters a percentage, and the browser computes the price:
   - `basePrice` is `original_price` if it exceeds `price`, otherwise `price` (`:104-108`).
   - `salePrice = round(basePrice * (1 - pct/100))` with `0 < pct < 100` (`:112-114`).
2. Apply (`:116-141`): `update({on_sale: true, original_price: basePrice, price: salePrice})` on `db_products`. **This overwrites the live `price` column.** The cart, the order and the product page read `price`, so sale pricing is simply the current price.
3. Remove (`:144-168`): `update({on_sale:false, price: original_price ?? price, original_price: null})`.
4. Display: `DBProductPage.tsx:273-275, 361-366` shows a "N% off" badge. **The discount percentage is computed against the sale price (`/ product.price`) there**, whereas the admin screen divides by `original_price` (`SalesManagement.tsx:336-337`). The same product therefore shows two different percentages.
5. `SalesPage.tsx:94-128` classifies items using `on_sale`, `original_price > price`, and a **tag or name substring match** ("sale", "clearance", "demo"). It also merges the static `bikes` and `products` arrays (`:137-139`).
6. Expiry:
   - **Product-level sales have no start or end date.** `db_products` has no `sale_ends_at` (`supabase_schema.sql:28-48`). The sale lasts until an admin clicks Remove.
   - The `sales` table has `valid_until`, and `Header.tsx:112-120`, `AnnouncementBar.tsx:20-30`, `DynamicSaleBanner.tsx:12-24` and `SalesPage.tsx:57-62` filter banners by it. **The app never inserts or updates `sales` rows (no write call exists in `src/`), and no code links a `sales` row to a product.** The banner and the product price are unrelated.

### 1.5 Rental enquiry

1. `Rental.tsx` renders `RentalBikes.tsx`. Rental options and per-day prices are hardcoded in the component (`pricePerDay` values), with `WHATSAPP_PHONE = "919884057575"` at `:18`.
2. "Direct" and "dialog" paths (`:35-57`) compose a `wa.me` URL with bike, rate, days, optional start date, name, phone and notes, and call `window.open`.
3. **Nothing is written to Supabase and no EmailJS is sent.** There is no availability, deposit, booking record or status. The estimate (`pricePerDay * days`, `:44`) exists only in the WhatsApp text. Whether the customer actually sends the message is invisible to the store.

### 1.6 Contact, product question and review submission

**Contact** (`Contact.tsx:23-66`):
1. Validates name, email and message (`:26-29`). The email format is not checked beyond the input type.
2. Inserts into `enquiries` (`:35-42`). On error it throws and shows a toast.
3. Calls `sendCustomerAutoReply({to_name, to_email})` (`:48-51`) with only two params. The template placeholders for subject and message may be blank (**Suspected**, templates not inspected).
4. On email failure: a warning toast and the flow continues (`:52-56`).
5. **No admin notification is sent.** `sendAdminNotification` is exported (`emailjs.ts:10-16`) but has **zero call sites** in `src/`. The admin only finds out by opening the admin panel. Note that the admin panel has no Enquiries tab at all (tabs imported at `AdminDashboard.tsx:24-31` cover Products, Sales, Orders, Queries, Reviews, Services, Events, Logs), so `enquiries` rows (Contact and Cart Enquiry) are never shown to staff. **Verified by import list.**

**Cart enquiry** (`CartDrawer.tsx:21-71`):
1. Requires login, then inserts into `enquiries` with name derived from the email prefix (`:38-45`).
2. Calls `sendCustomerAutoReply` with subject and message (`:51-56`). Email failure gives a warning toast (`:57-60`). On success the cart is cleared (`:63`).

**Product question** (`ProductQueryForm.tsx:18-42`):
1. Validation: name, email and message must be non-empty (`:20-23`).
2. Inserts into `product_queries` with `status: "pending"` (`:25-32`).
3. **No email is sent to the admin or the customer.** The form is mounted only on `ApparelAccessoryPage.tsx:402`. DB product pages (`DBProductPage.tsx`) and bike pages show reviews only.
4. Admin reply (`QueriesManagement.tsx:38-79`): it updates the row (`:41-52`), then calls `sendReplyEmail` (`:57-63`), then logs. If the email fails it shows an error toast (`:66`) and **then still shows "Reply sent!" (`:69`)**. The row is marked `replied` regardless.

**Review** (`ReviewSection.tsx:79-103`):
1. Validation: name, email, rating and text must be present (`:81`).
2. Inserts directly into `product_reviews` (`:86-93`). **There is no approval step, so reviews publish immediately.** `fetchReviews` (`:68-77`) reads every row for the product. There is no purchase verification, no login, and no email validation.
3. No email is sent. Admin reply (`ReviewsManagement.tsx:44-80`) follows the same save, email, "Reply sent!" pattern, with the same message-after-failure flaw (`:66-69`).

EmailJS summary (`emailjs.ts`): `initEmailJS`, `sendAdminNotification` (unused), `sendCustomerAutoReply` (Contact, CartDrawer), `sendReplyEmail` (admin Queries and Reviews). The public key, service id and template ids are `VITE_*` values that ship in the bundle. There is no server-side rate limit (EmailJS limits are account-level, **Suspected**).

---

## 2. Client-trust table

Everything below is computed or chosen in the browser and written with the anon key. With the repository's open RLS, an attacker can call PostgREST directly with arbitrary values (no UI needed). With stricter RLS but no server function, the same fields would still be client-decided.

| # | Field | Where decided | Written to | Risk (attacker using the anon key directly) |
|---|---|---|---|---|
| 1 | `orders.items[].price` | `CheckoutModal.tsx:20-24,73-85`, from the cart `price` captured at add time | `orders.items` | Insert an order with any price (for example 1 INR for a 90,000 INR bike). The admin sees an order with a fraudulent price. |
| 2 | `orders.total_amount` | `CheckoutModal.tsx:41-44,93` | `orders` | Independent of items. A total of 0 or a negative value is accepted (`numeric NOT NULL`, no CHECK, `supabase_schema.sql:91`). |
| 3 | `orders.payment_method` | UI toggle `:18,94` | `orders` | Free text column (`:92`). No CHECK constraint. Any string. |
| 4 | `orders.order_status` | `:95` constant "order placed" | `orders` | A direct insert can set `delivered`. Because the policy is public UPDATE, **anyone can change any order's status, total or address**. |
| 5 | `orders.user_id` | `:96` from `useAuth()` | `orders` | Not bound to `auth.uid()`. An attacker can claim another user's id (so the order shows in that user's "My Orders"), or omit it. The silent retry (`:101-106`) also creates ownerless orders. |
| 6 | `orders.customer_*`, `delivery_address` | form | `orders` | No server validation of phone or email. Order spam is unlimited (no rate limit, no CAPTCHA). |
| 7 | Order line existence | cart `dbProductId`, `id` | `orders.items` | Nothing checks that product ids exist or are active. Items can be invented. |
| 8 | `db_products.stock_quantity` | `CheckoutModal.tsx:120` | `db_products` | Anyone can set stock to any value, or drive it to 0 (cheap denial of sale). The checkout also writes stock from the browser, so a forged checkout can zero the stock without an order. |
| 9 | `db_products.stock_status` | `CheckoutModal.tsx:121-126` (rule: 0 / at most 5) | `db_products` | Derived label is decided in the browser and can contradict the quantity. |
| 10 | `db_products.price`, `original_price`, `on_sale` | `SalesManagement.tsx:104-114,121-127`, `ProductsManagement.tsx:475-486` | `db_products` | Public write on prices: set any price, then buy at that price through the normal flow (the "price" is also trusted at checkout). |
| 11 | `db_products.variant_stock` | `ProductsManagement.tsx:1076-1083` | `db_products` | Total is computed in the browser and mirrored into `stock_quantity` and `stock_status`. Can be set arbitrarily. |
| 12 | `db_products.is_active` | `ProductsManagement.tsx:480` | `db_products` | Anyone can unpublish or publish products. |
| 13 | `service_requests.total_price` | `ScheduleAppointment.tsx:80-83,128` (package price from `services.ts` + 299 + 199) | `service_requests` | Client chooses the price. Package price is not re-derived from `package_id` on the server. |
| 14 | `service_requests.status` | `ScheduleAppointment.tsx:134`; admin `ServicesManagement.tsx:98` | `service_requests` | A direct insert can start at "delivered". Anyone can change any request's status. |
| 15 | `service_requests.customer_email` (identity link) | form `ServiceRequestForm.tsx` | `service_requests` | Dashboard ownership is by email string (`UserDashboard.tsx:87`). Spoofable, with no email verification and no `user_id`. |
| 16 | `service_requests.service_date`, `service_time_slot` | `ScheduleAppointment.tsx:130-131` | `service_requests` | A locale string and a free-text slot. No capacity or conflict check. Any value accepted. |
| 17 | `service_requests.bike_photos`, `invoice_url` | `upload.ts` | `service_requests`, storage | Public-write storage bucket (`supabase_schema.sql:243-252`). Arbitrary URL strings or `data:` URIs of any size. The admin opens these URLs (`ServicesManagement.tsx:69-90` calls `window.open` and `document.write` on URLs). Stored-XSS and phishing risk. **Suspected** (exploit depends on live storage policy). |
| 18 | `admin_activity_logs.admin_email`, `details` | `activityLogger.ts:11-18` | `admin_activity_logs` | The identity is a constant env value. Rows are forgeable, deletable, and `clearAdminActivities` deletes them all (`:62-75`). The audit trail has no integrity. |
| 19 | `product_reviews.rating`, `customer_*`, `review_text` | `ReviewSection.tsx:86-93` | `product_reviews` | No range check on rating (the UI limits it to 1..5, the table does not), impersonation of any name, review bombing, no purchase proof. Rating average computed in the browser (`:105-107`). |
| 20 | `product_reviews.admin_reply`, `product_queries.admin_reply/status` | admin UI | same tables | Public UPDATE means anyone can post an "admin reply" or edit or delete any review. |
| 21 | `enquiries.*` | `Contact.tsx:35-42`, `CartDrawer.tsx:38-45` | `enquiries` | Spam, and PII (names, emails) readable by everyone under `FOR ALL USING (true)`. |
| 22 | Admin identity for all writes | `AdminLogin.tsx:7-8,34` | all admin writes | There is no server-side admin concept. The "admin" is the same anon role as every visitor. |

Read exposure (**Suspected**, from the repository policies): `orders` (names, phones, addresses, totals), `service_requests` (phones, photos), `enquiries`, `product_queries` and `product_reviews` (emails) are all readable by anyone with the anon key. Verified from `supabase_schema.sql:100,123,146,200`. Live state unknown.

---

## 3. Edge cases (with evidence)

### 3.1 Variant stock vs `stock_quantity`
- Product pages gate on per-variant stock: `isSelectedVariantInStock` uses `variant_stock[size / color]` if the map is non-empty (`DBProductPage.tsx:154-165`).
- Checkout deducts only `stock_quantity` (`CheckoutModal.tsx:114-126`). **`variant_stock` is never decremented.** The cart line holds `color` and `size` (`:79-82`), but they are not used for the deduction.
- Consequence: after any number of sales, a variant continues to show "in stock" because `variant_stock` is unchanged, while `stock_quantity` and `stock_status` fall. The two diverge until an admin re-saves the product, which recomputes `stock_quantity` as the variant sum (`ProductsManagement.tsx:1076-1083`) and **restores the sold units**. **Verified.**
- Static (non-DB) legacy items have no `dbProductId` and no stock tracking at all (`ApparelAccessoryPage.tsx:79-92`).
- The static-bike conversion invents `stock_quantity: 5` (`DBProductPage.tsx:75`).

### 3.2 Concurrent orders and overselling
- Stock is read, computed and written back as `select`, then `update` per line (`CheckoutModal.tsx:114-126`). Two simultaneous checkouts both read N and both write N-1 (a lost update). **Verified.**
- Nothing checks stock before insert. `Math.max(0, ...)` (`:120`) hides overselling: an order for 3 against 1 in stock records the full order and clamps stock to 0, with no signal. **Verified.**
- The order insert happens before the stock step. Overselling is never blocked, only masked.

### 3.3 Partial failures
- Order insert fails: a toast, the cart is kept, and no stock change. Acceptable (`:108-109`).
- Order succeeds, stock select or update fails: **no error handling** (`:114-127`). The result is an order with no stock deduction, and the customer still sees success. Orphan state with no reconciliation or log. **Verified.**
- Mid-loop failure (a network drop on line 2 of 3): lines 1 and 2 are partially deducted and the rest are not. There is no compensation. **Verified.**
- Stock updated but the success screen not shown (tab closed): the order is stored and the stock is deducted, so this case is consistent. The cart is not cleared.
- A double click on submit is guarded by `submitting` and the disabled button (`:308`), but the page can be reloaded and the form resubmitted. There is no idempotency key. After success the order is created; after a network timeout on the insert response, a retry creates a duplicate order. **Suspected** (timing).
- The `user_id` retry (`:101-106`) sends a second insert. If the first insert partially succeeded, a duplicate is possible (**Suspected**).

### 3.3b Cart line identity (found while tracing)
- Cart lines merge on `id` alone (`CartContext.tsx:34`). `DBProductPage` derives the id with `hashId = sum(charCodes) % 900000 + 100000` (`DBProductPage.tsx:19-20`). A UUID has 36 characters, so the sum lies in a narrow band (about 1,500 to 3,500 for hex digits and dashes). **Many distinct products will collide on the same cart id**, and the second product is silently added as quantity to the first line. Same function in `ProductPage.tsx:30`. **Verified** by reading the function. The collision rate was not measured.
- Even without collisions, the same product in a different size or colour has the same id. It increments the existing line and **keeps the first size and colour** (`CartContext.tsx:34-36`). The order records the wrong variant. **Verified.**

### 3.4 Unpublished or inactive products in the cart
- Product pages read `is_active = true` only at page load (`DBProductPage.tsx:96`). The cart stores the line snapshot, and checkout never re-reads the product. A product unpublished, deleted or repriced after add-to-cart can still be ordered at the old price. **Verified.**
- The stock update on a deleted product silently no-ops (`maybeSingle`, `if (data)` at `CheckoutModal.tsx:119`), so the order is recorded for a product that no longer exists.
- Static items (`bikes.ts`, `products.ts`) are never subject to `is_active`.
- `ProductPage.tsx` and `SalesPage.tsx:55` filter on `is_active`, but the home grids and category pages were not traced. The cart/CheckoutModal path has no check regardless.

### 3.5 Sale price expiry
- No product-level expiry exists (see 1.4). A sale price persists indefinitely, and the price column itself is overwritten, so after expiry the original price must be restored manually. **Verified.**
- Cart lines keep the add-time `price` (`DBProductPage.tsx:242`). If a sale ends while an item is in the cart (or a tab stays open), the customer pays the old sale price. The reverse also holds: a price rise is not reflected. **Verified.**
- Banner expiry (`valid_until`) is enforced in four components, but the dates are not tied to products (1.4).
- Date comparison uses the client's `new Date().toISOString()` (`SalesPage.tsx:50`, `Header.tsx:113`), so it depends on the visitor's clock. Low impact.

### 3.6 Orders with a missing `user_id`
- Guests cannot reach checkout from the drawer (login redirect, `CartDrawer.tsx:145-150`), but the modal itself has no auth guard and the insert works without `user_id` (`CheckoutModal.tsx:96`).
- A missing `user_id` arises from: the `42703` retry (`:101-106`); the column not migrated (ARCHITECTURE and status report mark the migration as pending; **Suspected**); or a direct API insert.
- Such orders are invisible in "My Orders" (`UserDashboard.tsx:80-83`, `.eq("user_id", userId)`). No fallback by email or phone exists. The customer has no way to see or track the order. **Verified.**
- The dashboard swallows query errors (`:94-96` only sets state when there is no error). If the `user_id` column is missing, the dashboard silently shows no orders.

### 3.7 Quantity limits
- Product page: min 1, no maximum (`DBProductPage.tsx:447,454`). Cart: `updateQuantity` has no maximum, and any value above 0 is accepted (`CartContext.tsx:47-53`). The cart never compares against stock or `variant_stock`.
- A directly inserted order can have any quantity (including negative or fractional, within jsonb).
- Checkout negative-quantity cases are not reachable from the UI but are from the API.

### 3.8 Cart loss on refresh
- The cart is `useState([])` (`CartContext.tsx:29`). A refresh, a tab close or an auth redirect that triggers a full page load empties the cart. The checkout path redirects to `/auth?redirect=/shop` for guests via `navigate()` (SPA navigation, so state survives), but any external redirect (OAuth, email verification) loses it. **Verified** by reading; the redirect behaviour of `Auth.tsx` was not traced.
- No `localStorage` persistence, no server cart. The checkout form is also lost on close (`reset()`, `CheckoutModal.tsx:46-58`).

---

## 4. Gaps against a minimum viable commerce flow

| Capability | State | Evidence |
|---|---|---|
| Order cancellation (customer or admin) | **Missing** | Status set has no cancelled value (`OrdersManagement.tsx:8,199-206`; `Order.order_status` type `supabase.ts:76`). No button in `UserDashboard.tsx`. |
| Restock on cancel or return | **Missing** | Nothing writes stock outside `CheckoutModal.tsx:111-128` and the product editor. Stock only decreases through orders. |
| Order confirmation to customer | **Missing** | `CheckoutModal.tsx` has no `emailjs` import. The success screen has no order number (`:159-170`). |
| Order notification to admin | **Missing** | `sendAdminNotification` has no callers. |
| Order status-change notification | **Missing** | `OrdersManagement.tsx:31-47` only toasts and logs. |
| Order history for the customer | **Partial** | `UserDashboard.tsx:80-83` (orders by `user_id`, with the status badge `:197`). Misses ownerless orders (3.6), and cancelled and refunded states. There is no order number, no invoice view and no reorder. |
| Admin audit trail | **Weak** | `logAdminActivity` (`activityLogger.ts`) logs only the order status change and a few actions. It records no before/after values, no real identity (constant email), silently falls back to `localStorage`, is deletable (`clearAdminActivities` `:62-75`) and is forgeable. Product edits, deletes and stock changes were not seen logged in the order path. |
| Invoice and GST (note only) | **Missing** | The order stores no GSTIN, tax breakup, invoice number or HSN. Totals are tax-agnostic. The service request has an `invoice_url`, which is a customer-uploaded purchase proof, not a store invoice. Needs a business decision. |
| Payment capture, refunds, reconciliation | **Out of scope** (future integration point) | `payment_method` is a label only. |
| Service estimate approval persistence | **Missing** | `EstimateApproval.tsx:18` keeps `status` in `useState`. `handleApprove` (`:20-23`) and `handleRequestChanges` (`:25-31`) only set local state and call optional callbacks. **The component is not imported by any page** (it is only exported from `services/index.ts`). `ServiceRequest` has no `estimated_cost`, `estimate_status`, `approved_at` or `change_request` field (`supabase.ts:110-129`), and the admin has no UI to enter an estimate. The "awaiting-approval" stage exists in the tracker with no mechanism behind it. |
| Service reminders | **UI only** | `ReminderSettings.tsx` is not mounted or persisted. (Noted from the status report; the component was not traced further.) |
| Service booking confirmation (email) | **Missing** | `ScheduleAppointment.tsx:137-143`: no email on insert. |
| Service slot capacity | **Missing** | `TimeSlotSelector.tsx:20-24` all slots `available: true`. |
| Rental booking record | **Missing** | WhatsApp only (1.5). |
| Enquiry inbox for admin | **Missing** | No Enquiries tab, so Contact and Cart Enquiry submissions are not viewable (`AdminDashboard.tsx:24-31`). |

---

## 5. Proposed P02+ workflow tasks

Dependency key: A1 = Agent1 (UI), A2 = Agent2 (backend, SQL, RLS), A4 = Agent4 (QA). SQL is delivered as reviewed files only (CLAUDE.md section 5). Nothing here is to be applied live by an agent.

| ID (proposed) | Task | Depends on | Notes |
|---|---|---|---|
| P02-A2-01 | `place_order` Postgres function (RPC). Server recomputes every line price from `db_products`, checks `is_active` and stock (per variant), writes the order and decrements stock atomically in one transaction (`SELECT ... FOR UPDATE`), derives `total_amount`, and binds `user_id` to `auth.uid()`. Returns order id and number. | A2 only for SQL; decision needed on RPC vs Edge Function (CLAUDE.md section 8). | Fixes findings F1, F2, F3, F4 and edge cases 3.1 to 3.4. |
| P02-A3-01 | Rewire `CheckoutModal` and `CartContext` to call the RPC, show the server-calculated total and handle stock errors per line. | P02-A2-01 (the function contract); A1 for UI polish. | Agent3 owns the workflow logic. Will request approval for any shared-file changes. |
| P02-A3-02 | Cart identity and persistence: line key = product id + size + colour (replace `hashId`), quantity cap against known stock, `localStorage` persistence, re-validation (price and `is_active`) when the cart opens. | None for logic; A1 for drawer UI to show prices, totals and stock warnings. | Fixes the 3.3b collision and merge bugs, 3.7 and 3.8. |
| P02-A2-02 | RLS rewrite for `orders`, `service_requests`, `enquiries`, `product_queries`, `product_reviews`, `admin_activity_logs`: public INSERT with column limits or via RPC, owner SELECT (`auth.uid()`), admin role for UPDATE and DELETE. Admin role via Supabase Auth. | Orchestrator decision on admin auth. A1 for admin login UI. | Blocks safe delivery of everything else. |
| P02-A2-03 | Order lifecycle schema: `cancelled` status, `cancel_order` RPC (restock inside the transaction, status transition rules), order number, status history table (who, when, from, to). | P02-A2-01, P02-A2-02. | Agent3 supplies the rules (allowed transitions, who can cancel and until when). |
| P02-A3-03 | Admin Orders workflow: cancel with reason, transition guard, status history view, customer notification on status change. | P02-A2-03; A1 for UI. | |
| P02-A3-04 | Notifications: order confirmation to the customer, "new order / service / enquiry" to the admin (use the existing `sendAdminNotification`), service status-change emails, fix the "Reply sent!" after email failure. | EmailJS template decisions from the business owner. Long term: a server-side send (Edge Function) so that keys are not public (A2). | |
| P02-A2-04 | Sale model: add `sale_price`, `sale_starts_at`, `sale_ends_at` on `db_products` (or a `product_sales` table). Price served by a view or RPC based on time, so base `price` is never overwritten. | A2 SQL; A1 for admin form and badge. | Agent3 defines the rules (stacking, rounding, display percent). |
| P02-A2-05 | Service request hardening: `user_id`, server-computed price from `package_id`, `estimated_cost`, `estimate_status`, `estimate_note`, `approved_at`, slot capacity check, date as `date` type. | P02-A2-02. | |
| P02-A3-05 | Service estimate approval: admin enters an estimate, status moves to awaiting-approval, customer approves or rejects in `UserDashboard` (persisted), notifications. Mount `EstimateApproval` with a real callback. | P02-A2-05; A1 for UI. | Closes the gap in section 4. |
| P02-A3-06 | Admin Enquiries tab (read, mark handled), review moderation (approve before publish, optional verified purchase), query form on DB product pages. | P02-A2-02; A1 for UI. | |
| P02-A3-07 | Rental: decide whether WhatsApp-only is acceptable. If not, persist `rental_requests` (enquiry record plus status). | Business decision; A2 table and RLS; A1 UI. | |
| P02-A4-01 | QA: e2e tests with the fake-Supabase harness for checkout success, stock error, sold-out, cart persistence, cancel and restock; security tests for the RLS (staging required, which does not exist yet). | After the above. | |
| Future | Payment gateway integration point: the RPC returns an order id and amount, and a later Edge Function creates the gateway order and handles webhooks and refunds. | Business decision B3. | Not planned in P02. |
| Future | Invoice and GST: GSTIN, tax split, invoice numbering, PDF. | Business and accountant input. | Note only. |

---

## 6. Findings ranked

| ID | Sev | Finding | Label | Evidence |
|---|---|---|---|---|
| F1 | P0 | Order total and line prices are client-supplied and stored unchanged. Anyone can place an order at any price. | Verified (code). The live exploit depends on the live RLS, which is Suspected open. | `CheckoutModal.tsx:20-24,73-99`; `supabase_schema.sql:91,100` |
| F2 | P0 | Stock is decremented from the browser with a read-then-write: non-atomic, unchecked errors, and attackable via public UPDATE on `db_products`. | Verified (code) / Suspected (live RLS) | `CheckoutModal.tsx:111-128`; `supabase_schema.sql:54` |
| F3 | P0 | Business and PII tables are fully public under the repository schema: `orders`, `service_requests`, `enquiries`, `product_*`, `admin_activity_logs`. Customer data is readable and mutable by anyone. | Verified (schema) / Suspected (live) | `supabase_schema.sql:22,54,76,100,123,146,200,225,269` |
| F4 | P0 | The admin identity is client-side only, so every admin action and the audit log are unauthenticated and forgeable. | Verified | `AdminLogin.tsx:7-8,34`; `AdminDashboard.tsx:63-64`; `activityLogger.ts:11-18` |
| F5 | P1 | Overselling is possible and masked: no stock check before insert, a lost update under concurrency, and `Math.max(0, ...)` hides shortfalls. | Verified | `CheckoutModal.tsx:99,114-126` |
| F6 | P1 | `variant_stock` is never decremented, so variants stay "in stock" while `stock_quantity` falls. An admin re-save restores sold units. | Verified | `CheckoutModal.tsx:114-126`; `DBProductPage.tsx:154-165`; `ProductsManagement.tsx:1076-1083` |
| F7 | P1 | Cart line identity is wrong. `hashId` (sum of character codes) collides across products, lines merge by `id` only, and a different size or colour of the same product merges into the first variant. | Verified (logic) / collision rate not measured | `DBProductPage.tsx:19-20`; `CartContext.tsx:34-36` |
| F8 | P1 | The order insert and stock update are not transactional. A stock failure still shows success, with no compensation or log. | Verified | `CheckoutModal.tsx:108-130` |
| F9 | P1 | No order cancellation or restock, no customer confirmation, no status-change notification, and no admin notification on any event (`sendAdminNotification` has zero callers). | Verified | `OrdersManagement.tsx:198-206`; `emailjs.ts:10-16`; grep of `src/` |
| F10 | P1 | Orders without `user_id` (the `42703` retry, an unmigrated column, or API inserts) are invisible to the customer, and the dashboard swallows the query error. | Verified (logic) / migration status Suspected | `CheckoutModal.tsx:101-106`; `UserDashboard.tsx:80-83,94-96` |
| F11 | P1 | Sale pricing overwrites `price` with no start or end date. The sale never expires, and the `sales` table is unrelated to the product price. Cart prices stay stale. The discount percentage is computed differently in two places. | Verified | `SalesManagement.tsx:104-127,336-337`; `DBProductPage.tsx:273-275`; `sales` writes absent from `src/` |
| F12 | P1 | Service request ownership is by typed email (spoofable, case-sensitive) with no `user_id`. The price and status are client-chosen. No booking confirmation, and no slot capacity. | Verified | `ScheduleAppointment.tsx:128-137`; `UserDashboard.tsx:84-88`; `TimeSlotSelector.tsx:20-24` |
| F13 | P1 | Service estimate approval is not persisted, and the component is unused. The schema has no estimate fields. | Verified | `EstimateApproval.tsx:18-31`; `supabase.ts:110-129` |
| F14 | P1 | The admin has no view of the `enquiries` table (Contact and Cart Enquiry). Product questions and reviews also trigger no admin email, so staff learn of customer messages only by opening the matching tab. | Verified | `AdminDashboard.tsx:24-31`; `ProductQueryForm.tsx:25-32`; `ReviewSection.tsx:86-93` |
| F15 | P1 | Cart and quantity have no maximum, and no check against stock at add or checkout. The cart is lost on refresh. | Verified | `CartContext.tsx:29,47-53`; `DBProductPage.tsx:454` |
| F16 | P1 | Reviews publish without moderation or purchase verification and can be forged under any name or email. | Verified | `ReviewSection.tsx:68-93` |
| F17 | P2 | Admin reply flows show "Reply sent!" after an email failure, and mark the query "replied". | Verified | `QueriesManagement.tsx:64-70`; `ReviewsManagement.tsx:66-69` |
| F18 | P2 | The cart drawer shows no prices or total. The checkout is the first place the customer sees the total, and a price of 0 (missing price) hides the total (`total > 0`). | Verified | `CartDrawer.tsx:94-128`; `CheckoutModal.tsx:192-206` |
| F19 | P2 | `getItemPrice` falls back to `0` silently, so an order can be stored with 0 for items with no price. | Verified | `CheckoutModal.tsx:20-24` |
| F20 | P2 | The Contact auto-reply passes only `to_name` and `to_email`, so the template's subject and message fields may render blank. | Suspected (templates not inspected) | `Contact.tsx:48-51` |
| F21 | P2 | Rental is WhatsApp-only with no persistence. Prices and the phone number are hardcoded. Whether the enquiry was sent is not known to the store. | Verified | `RentalBikes.tsx:18,35-57` |
| F22 | P2 | The service date is stored as a locale-dependent string (`toLocaleDateString`) and the slot as free text, making ordering and conflict detection unreliable. | Verified | `ScheduleAppointment.tsx:130-131`; `supabase_schema.sql:182-183` |
| F23 | P2 | The upload fallback stores whole images as base64 `data:` URLs in rows. Admin opens URLs with `window.open` or `document.write`, which could enable stored XSS. | Suspected (depends on live storage and policy) | `upload.ts:166-181`; `ServicesManagement.tsx:69-90` |
| F24 | P2 | No idempotency on order submit (a duplicate after a timeout and retry is possible), and no rate limiting or CAPTCHA on any public form. | Suspected | `CheckoutModal.tsx:99-106` |
| F25 | P2 | Invoice, GST, order number and a customer-facing receipt are absent (noted only). | Verified (absence) | `supabase_schema.sql:82-95` |
| F26 | P2 | Documentation drift: the status report cites `BikeServicing.tsx:227` for the service insert, but the insert is at `ScheduleAppointment.tsx:137`. `TODO.md` lists all 12 service components unchecked although the files exist. | Verified | `BikeServicing.tsx:40`; `ScheduleAppointment.tsx:137`; `TODO.md` |

---

## 7. Limitations
- Live Supabase policies, applied migrations (`orders.user_id`, `profiles`), EmailJS templates and quotas, and production hosting were not inspected. Anything depending on them is marked Suspected.
- Home grids, category pages, `Auth.tsx` redirect behaviour and `ReminderSettings` usage were only partly traced. The `hashId` collision probability was reasoned from the function, not measured.
- No tests, build or lint were run (read-only audit).
