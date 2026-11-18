# Agent3 handoffs: E-commerce business workflows

Written by Agent3 only. Append-only: add one block per task (or revision) at the bottom and never edit earlier blocks.
After writing, notify ORCH and stop.

## Handoff template
```
## HANDOFF <Task ID>[-r<n>]  (YYYY-MM-DD)
- Status: READY_FOR_REVIEW | PARTIAL | BLOCKED
- Branch: agent3/<task-id>-<slug>
- Base SHA → head commit SHA:
- Completed changes (file → what changed and why):
- Files touched outside the permitted list: none | <list + justification>
- Test results (command → result):
  - npm test →
  - npx tsc -p tsconfig.app.json --noEmit →
  - npx eslint <changed files> →
  - npm run build →
  - other (e2e / screenshots / SQL dry-run) →
- Acceptance criteria: 1 ✅/❌ …
- Unresolved issues / risks:
- Dependencies or requests for other agents / ORCH:
```

---

## Handoffs

## HANDOFF T-P02-A3-01  (2026-11-18)
- Status: READY_FOR_REVIEW (with one unresolved risk flagged below — see "Unresolved issues")
- Branch: agent3/T-P02-A3-01-cart-checkout
- Base SHA → head commit SHA: 2f3cace → 504c471
- Completed changes (file → what changed and why):
  - `src/lib/cart.ts` (new) — pure cart logic: `makeLineId`, `resolveVariantKey` (extracted from
    the identical inline logic in DBProductPage.tsx/ProductPage.tsx), `addLine`/`updateLineQuantity`/
    `removeLine`, `serializeCart`/`deserializeCart` (storage v2, drops malformed/legacy numeric-id
    entries), `applyRevalidation`, `buildOrderPayload` (never includes a price), `parseRpcError`
    (maps every contract error code to a customer-friendly message, shared by checkout and booking).
  - `src/test/cart.test.ts` (new) — 40 unit tests covering all of the above, mocking nothing but data.
  - `src/contexts/CartContext.tsx` — rewritten. `CartItem` is now
    `{lineId, productId(uuid), variantKey|null, name, brand, image, size, color, price, quantity, issues?}`.
    Hydrates from / persists to `localStorage["pb_cart_v2"]` (every access in try/catch). `addItem`
    rejects (toast + no-op) anything without a real uuid `productId`. New `revalidate()` queries
    `db_products` by id and stores per-line `issues` via `applyRevalidation`. `removeItem`/`updateQuantity`
    now take `lineId` instead of a numeric id.
  - `src/lib/serviceUploads.ts` (new, temporary shim per the contract) — `uploadServiceFile`/
    `getServiceFileUrl` against the private `service-uploads` bucket (`incoming/<uuid>.<ext>`,
    upsert:false, throws on failure; 3600s signed URL; http(s)/data: pass-through). Does not touch
    `src/lib/upload.ts`.
  - `src/components/CheckoutModal.tsx` — rewritten. Revalidates on open; one `crypto.randomUUID()`
    idempotency key per checkout attempt, reused on retry; calls
    `rpc('create_order', {p_items, p_customer, p_payment_method, p_idempotency_key, p_expected_total})`;
    blocks submission while any line has an issue (shown per-line); re-revalidates on
    `price_changed`/stock-related errors; shows the server's `order_number` on success. No client
    stock writes, no static-list price fallback, no `user_id` retry.
  - `src/components/CartDrawer.tsx` — keyed by `lineId`; **removed the pre-existing guard that
    redirected guests to `/auth` before opening checkout** (deviation, see below) — the contract
    says "Guests can check out", and `create_order` takes `user_id` from `auth.uid()` (null for a
    guest), so gating the UI on login contradicted the contract.
  - `src/pages/DBProductPage.tsx`, `src/pages/ProductPage.tsx` — `hashId` deleted. Add-to-cart now
    resolves the variant key via `resolveVariantKey` and passes the product's real UUID plus
    `quantity` directly to `addItem(item, quantity)` (the old `setTimeout(updateQuantity...)`
    pattern is gone). `ProductPage`'s static-bike branch (`src/data/bikes.ts`, no real db UUID) now
    shows a toast and does not add to cart (see "Unresolved issues" — static bikes). `ReviewSection`
    on `ProductPage` now uses the real db UUID when one exists, instead of the hash (this also fixes
    a pre-existing bug where the same DB product showed different reviews on `/product/:id` vs
    `/db-product/:id`).
  - `src/pages/ApparelAccessoryPage.tsx` — this route's product list (`src/data/products.ts`) is
    always empty (dead route); add-to-cart now shows a toast instead of silently queuing an item with
    no real id.
  - `src/pages/ScheduleAppointment.tsx` — uploads go through `uploadServiceFile`; 10MB client-side
    size check before upload; submits via `rpc('create_service_request', {p_request, p_idempotency_key})`
    with one idempotency key per booking attempt; date sent as local `YYYY-MM-DD`; success modal shows
    the server's `reference` and, once returned, the server-confirmed total (labelled distinctly from
    the pre-submit estimate).
  - `src/components/services/TimeSlotSelector.tsx` — now takes `dateIso`, calls
    `rpc('get_slot_availability')` to disable full slots, falls back to all-enabled on any RPC failure.
  - `src/components/services/ServiceRequestForm.tsx` — `alert()` replaced with `toast.error`.
  - `src/pages/UserDashboard.tsx` — service requests filtered by `user_id` (not `customer_email`);
    order row shows `order_number` when present.
  - `src/components/admin/ServicesManagement.tsx` — photos/invoices resolved via `getServiceFileUrl`
    before rendering (new `ResolvedThumbnail` sub-component) or opening in a new tab; the
    `document.write` injection in the old "open in new tab" fallback is removed.
  - `src/components/admin/OrdersManagement.tsx` — shows `order_number`, `payment_status`, and each
    item's `variant_key`/`line_total` when present. The status `<select>` is unchanged (Phase 3).
  - `src/components/ReviewSection.tsx` — reads from `product_reviews_public` (never selects email);
    added a client-side 1–5 rating check. Insert is unchanged.
  - `src/lib/supabase.ts` — `Order` gets `order_number`, `payment_status`, `subtotal`,
    `idempotency_key`, `updated_at`; `OrderItem` gets `product_id`, `variant_key`, `line_total`
    (all additive/optional, old call sites unaffected); `ServiceRequest` gets `user_id`,
    `scheduled_date`, `reference`, `idempotency_key`.
  - `tests/e2e/lib/harness.mjs` — additive opt-in `rpcHandlers` option on `openPage()` to mock
    `POST /rest/v1/rpc/<name>`; when omitted (every existing test), behaviour is byte-for-byte
    unchanged (an unmatched RPC name still falls through to the pre-existing "writes are disabled" 403).
  - `tests/e2e/checkout.e2e.mjs` (new) — two variants → two cart lines; cart survives reload; the
    `create_order` request body never includes a price; `price_changed` keeps the modal open and a
    retry with the same idempotency key succeeds and shows the order number; 390px/1440px overflow
    checks. See "Unresolved issues" — this could not be run to completion in this session's environment.
- Files touched outside the permitted list: none.
- Test results (command → result):
  - `npm test` (`npx vitest run`) → **83/83 passed** (40 new in `src/test/cart.test.ts`, 43 pre-existing
    all still green).
  - `npx tsc -p tsconfig.app.json --noEmit` → **clean, 0 errors**.
  - `npx eslint <changed files>` → 16 errors / 2 warnings, **all pre-existing, identical in type, count
    and (module the diff's own line shifts) location** to the same files read at `2f3cace` via
    `git show 2f3cace:<file> | npx eslint --stdin --stdin-filename <file>` (verified file-by-file for
    OrdersManagement.tsx, ServicesManagement.tsx, DBProductPage.tsx, ProductPage.tsx,
    ServiceRequestForm.tsx, ReviewSection.tsx). **Zero new lint errors.** `src/lib/cart.ts`,
    `src/lib/serviceUploads.ts`, `src/test/cart.test.ts`, `CartContext.tsx`, `CheckoutModal.tsx`,
    `CartDrawer.tsx`, `supabase.ts`, `ApparelAccessoryPage.tsx`, `ScheduleAppointment.tsx`,
    `UserDashboard.tsx`, `TimeSlotSelector.tsx` → 0 problems.
  - `npm run build` → **succeeds** (same >500kB chunk-size warning as baseline; no errors).
  - e2e — **could not be completed cleanly in this session's environment; see "Unresolved issues"
    below for the exact commands and errors.** All three required e2e files were run; none produced a
    trustworthy pass/fail signal.
- Acceptance criteria (against `docs/orchestration/tasks/agent3-task.md` T-P02-A3-01):
  1. ✅ `src/lib/cart.ts` + `src/test/cart.test.ts` — all listed functions implemented and unit-tested.
  2. ✅ `CartContext` shape, localStorage hydration/persistence (try/catch), `revalidate()`.
  3. ✅ `hashId` deleted everywhere (verified: `grep -rn hashId src/` → no matches). Product pages pass
     the real UUID + resolved variant key. Two sizes/colours → two lines (unit-tested; e2e assertion
     written but not confirmed running, see below). `setTimeout(updateQuantity...)` removed, replaced
     by `addItem(item, quantity)`. `ApparelAccessoryPage` cannot add an item without a UUID.
  4. ✅ `CheckoutModal` revalidates on open, blocks on any issue, calls `create_order` with the exact
     contract shape, re-revalidates on `price_changed`/stock errors, shows `order_number`, no client
     stock writes/price fallback/`user_id` retry.
  5. ✅ Booking: uploads via `uploadServiceFile`; submits via `create_service_request` with local
     `YYYY-MM-DD` + `slot_id`; `TimeSlotSelector` uses `get_slot_availability` with an all-enabled
     fallback; success shows `reference`; estimate labelled, server total shown after; oversized
     upload stops submission with a toast; `alert()` replaced.
  6. ✅ `UserDashboard` filters by `user_id`, shows `order_number`. `ServicesManagement` uses
     `getServiceFileUrl`, no `document.write`. `OrdersManagement` shows order number/payment
     status/variants; status `<select>` unchanged.
  7. ✅ `ReviewSection` reads `product_reviews_public`, validates rating 1–5 client-side; insert unchanged.
  8. ✅ `src/lib/supabase.ts` types updated.
  9. ⚠️ `tests/e2e/checkout.e2e.mjs` written exactly to the acceptance spec (opt-in `rpcHandlers`,
     asserts two-variant lines, reload persistence, no price in the request body, order number shown,
     390/1440px overflow checks) and the harness addition is additive-only — but it has **not been
     confirmed to pass**, see below.
  10. ⚠️ No new lint errors / tsc clean / `npm test` green / build succeeds — all confirmed true. The
      "existing e2e tests must still pass unchanged" half of this criterion is **unverified**, see below.
- Unresolved issues / risks (read this before merging):
  - **e2e tests could not be verified in this session's environment.** Chronology, exactly as it happened:
    1. `node tests/e2e/checkout.e2e.mjs` (foreground, 5 min timeout): failed fast (not a hang) with
       `TypeError: Cannot read properties of null (reading 'querySelectorAll')` inside
       `clickText` → `.product-options` scope not found on
       `tests/e2e/checkout.e2e.mjs:119` (`await clickText(page, "Add to Cart", ".product-options")`).
       This means the product detail page did not render the expected markup in time on that run.
    2. `node tests/e2e/search-and-filters.e2e.mjs` (foreground, 5 min timeout): **hung and was killed
       at the timeout.** The 14 tests that did complete before the kill **all failed** with "relevant
       product(s) not shown" for ordinary queries (`trek`, `giro`, `helmet`, `pump`, `shoes`, `tape`,
       `synapse`, `marlin`, `merida`, `cannondale`, …) — i.e. search returned none of the
       expected results for anything tried.
    3. `node tests/e2e/unpublished-visibility.e2e.mjs` (foreground, 5 min timeout): **hung and was
       killed at the timeout.** Of the 13 checks that completed, **every "published" surface reported
       the test product as hidden** (Shop search, Shop bike listing, Accessories listing, brand page,
       home page, both "similar products" surfaces, direct `/db-product/:id` URL) while every
       "UNPUBLISHED" check correctly reported hidden — i.e. published content is not showing up
       anywhere except a product's own direct bike URL.
    - All three runs show the **same signature**: content that should render/be found is not
      rendering/being found, on a dev server that had been started, stopped and restarted several
      times earlier in this session (including once by a `TaskStop` on a run that had been hung for
      over 30 minutes, and once concurrently with another e2e suite, which I now believe was a mistake
      — running two Puppeteer suites against one shared dev server at once is not something the
      harness is designed for and I should not have done it).
    - I have **not** been able to confirm whether this is (a) a stale/corrupted Vite dev-server state
      left over from this session's repeated start/stop cycles, or (b) an actual regression. Evidence
      pointing toward (a): `npx tsc --noEmit` is clean, `npm run build` succeeds, all 83 unit tests
      pass, and the diff in this branch touches none of `src/lib/search.ts`, `Shop.tsx`, `Header.tsx`,
      `CategoryListingPage.tsx`, `BikeCard.tsx`, `ProductCard.tsx`, `DbProductCard.tsx`, or any
      `is_active`/visibility-gating code — all of which is what these two failing suites actually
      exercise. I was explicitly instructed not to start new work (e.g. a clean-environment baseline
      comparison) to resolve this ambiguity, so **I am flagging it rather than asserting either way**.
    - **Request to ORCH/Agent4:** please re-run `node tests/e2e/search-and-filters.e2e.mjs`,
      `node tests/e2e/unpublished-visibility.e2e.mjs` and `node tests/e2e/checkout.e2e.mjs` on a
      freshly started dev server (kill anything on port 8080 first, confirm nothing else is using it)
      before relying on this branch. If `search-and-filters`/`unpublished-visibility` still fail
      identically on a clean server, that is a real, serious regression (though I cannot identify a
      mechanism for it from this branch's diff) and should block the merge; if they pass cleanly, the
      failures in this handoff were environmental and `checkout.e2e.mjs` likely just needs a retry
      (possibly with longer initial `waitForProductPage`/`settle` margins).
  - **Static bikes (`src/data/bikes.ts`) have no real `db_products` UUID.** `create_order` requires a
    product to exist in `db_products`, so these ~20 legacy hardcoded bikes can never be ordered through
    the new RPC-based checkout. `ProductPage.tsx`'s static-bike branch now shows a toast
    ("isn't available for online checkout yet... enquire via WhatsApp") instead of silently queueing
    an unorderable cart line. This is a deliberate, scoped decision (populating/migrating the catalogue
    is explicitly out of scope per CLAUDE.md §6), not an oversight — flagging it so ORCH can decide
    whether these should eventually be migrated into `db_products` (Phase 8 already lists "clean up
    dead routes and static lists").
  - **Deviation:** removed the guest-login gate in `CartDrawer.tsx`'s "Place Order" button. The task
    file didn't call this out explicitly, but the contract's "Guests can check out" decision directly
    contradicts the pre-existing UI gate, so I fixed it as part of closing A3/A4 on the client. Flagging
    for ORCH review since it's a behavior change beyond the literal diff list.
  - Package `supabase-js`'s `.rpc()` call sites (`CheckoutModal.tsx`, `ScheduleAppointment.tsx`,
    `TimeSlotSelector.tsx`) assume the RPC names/params/shapes exactly as specified in
    `phase-02-contract.md`; I have not seen Agent2's actual SQL, only the contract text.
- Dependencies or requests for other agents / ORCH:
  - Needs Agent2's `create_order`, `create_service_request`, `get_slot_availability` RPCs and the
    `service-uploads` bucket/policies to exist (staging) before this can be exercised against a real
    backend; until then this is verified against the fake-Supabase harness and unit tests only.
  - ORCH: please re-run the e2e suite per the request above before integration, and replace
    `src/lib/serviceUploads.ts` with a re-export from `./upload` at merge time once Agent2's
    `uploadServiceFile`/`getServiceFileUrl` land there.

## HANDOFF T-P03-A3-01  (2026-11-18)
- Status: READY_FOR_REVIEW
- Branch: agent3/T-P03-A3-01-order-lifecycle-ui
- Base SHA → head commit SHA: 46ec4b2 → (see the commit that carries this handoff)
- Completed changes (file → what changed and why):
  - `src/lib/orderStatus.ts` (new) — pure Phase 3 status logic, no Supabase/React: `ORDER_STATUSES`
    (the 7 canonical values) and `ORDER_STATUS_LABELS`; `normalizeOrderStatus` (maps every legacy
    string from the contract's "Legacy value mapping" and null/undefined onto the 7 values, same
    fallback the migration itself uses); `allowedAdminTransitions` (exactly the "Status model" table,
    including `cancelled`); `canCustomerCancel` (true only while `placed`); `PAYMENT_TRANSITIONS` /
    `allowedPaymentTransitions`; `statusProgress` (0-based timeline step, `null` for `cancelled`) and
    `PROGRESS_STEP_COUNT`.
  - `src/test/orderStatus.test.ts` (new) — 17 tests: every status round-trips through
    `normalizeOrderStatus`, every legacy value from the contract, null/undefined/unknown fallback,
    the admin transition table matches the contract exactly (including the disallowed jumps), the
    customer-cancel rule (true only for `placed`, including its legacy equivalents), the payment
    transition table, and `statusProgress`/`PROGRESS_STEP_COUNT`.
  - `src/lib/cart.ts` `parseRpcError` — added the 8 new Phase 3 error codes (`not_authorized`,
    `order_not_found`, `invalid_status`, `invalid_transition`, `cannot_cancel`,
    `invalid_payment_transition`, `too_many_open_orders` — exact contract wording — ,
    `status_change_via_rpc_only`). Splitting on the first `:` still works for `invalid_transition:
    placed->packed`-style details even though the detail itself contains `->`, since there's only one
    `:` in the message.
  - `src/test/cart.test.ts` — added the 8 new codes to the "every code maps to a message" table, plus
    two targeted tests (the exact `too_many_open_orders` string; the `->`-containing detail codes
    still parse past the first `:`).
  - `src/lib/supabase.ts` (types only) — `OrderStatusValue` (7 canonical + the legacy strings, with a
    comment steering callers to `normalizeOrderStatus` instead of comparing the union directly); new
    `OrderStatusHistory` interface; `Order` gained `cancelled_at`, `cancel_reason`, `cancelled_by`,
    `stock_released_at` and now types `order_status` as `OrderStatusValue`.
  - `src/components/admin/OrdersManagement.tsx` — rewritten. The free `<select>` and its direct
    `.update()` on `orders` are gone; status changes are buttons for `allowedAdminTransitions(order
    .order_status)` only, calling `rpc('admin_set_order_status', {p_order_id, p_new_status, p_note})`.
    Cancelling opens a `Dialog` asking for a reason (optional, since the RPC's `p_note` is optional)
    before calling the RPC with `p_new_status: 'cancelled'`. Payment buttons use
    `allowedPaymentTransitions(order.payment_status)` and `rpc('admin_set_payment_status', ...)`. Each
    order's expanded panel lazily fetches and shows an `order_status_history` timeline (admin SELECT
    only — no writes). Filter tabs are the 7 statuses plus "All" and "Active" (not delivered/
    cancelled), each tab showing a live count. Errors from either RPC go through `parseRpcError`. No
    `.update()` call on `orders` anywhere in the file.
  - `src/pages/UserDashboard.tsx` — `getOrderStatusInfo` now runs every status through
    `normalizeOrderStatus` (so legacy rows display correctly) and covers all 7 values including
    `cancelled`. New `OrderProgressTimeline` component (inline in this file, since it isn't on the
    permitted-files list as a separate component): a 6-step bar driven by `statusProgress`, or a red
    "Order Cancelled" panel with the reason when cancelled; horizontally scrollable so it never causes
    page-level overflow at 390px. A "Cancel Order" button appears only when `canCustomerCancel(order
    .order_status)`, opening a `Dialog` with an optional reason textarea; confirming calls
    `rpc('customer_cancel_order', {p_order_id, p_reason})` and updates the order locally from the
    RPC's response. No direct `.update()` on `orders`.
  - `src/pages/AdminDashboard.tsx` — the pending-orders stat query changed from
    `.neq("order_status", "delivered")` to `.in("order_status", ORDER_STATUSES.filter(s => s !==
    "delivered" && s !== "cancelled"))`, per the contract ("placed, confirmed, packed, shipped or
    out_for_delivery... also fixes the NULL bug"). Derived from `ORDER_STATUSES` rather than a second
    hard-coded literal list, so the two can't drift.
  - `tests/e2e/lib/harness.mjs` — added **only** the opt-in `restHandlers` option inside `openPage`'s
    request handler, exactly as scoped: a map of REST/Auth resource name -> `(url, req) => ({status,
    body})`, checked (for GET only) right before the existing `db_products` branch and after the
    existing write-refusal check. Default (`{}`, or the option omitted) falls through to the
    pre-existing behaviour byte-for-byte unchanged. `rpcHandlers` and everything else in the file is
    untouched.
  - `tests/e2e/order-lifecycle.e2e.mjs` (new) — see "e2e" below.
- Files touched outside the permitted list: none.
- Test results (command → result):
  - `npm test` → **108 passed** (whole suite; 17 new in `orderStatus.test.ts`, cart.test.ts grew by
    2 tests to 42).
  - `npx tsc -p tsconfig.app.json --noEmit` → clean, no errors.
  - `npx eslint .` → **41 errors** (6 warnings), all pre-existing and in files I didn't touch. Verified
    the baseline by stashing my changes and re-running: base is **42 errors**. My branch is actually
    **1 lower**, because the rewritten `OrdersManagement.tsx` removed a pre-existing `o.order_status as
    any` cast that tripped `@typescript-eslint/no-explicit-any`. No new lint errors anywhere in the
    diff. (Stash was applied back and dropped immediately after the comparison; `git status` confirmed
    all files were restored before continuing.)
  - `npm run build` → succeeds (`vite build`, same pre-existing "chunk larger than 500kB" advisory as
    before, unrelated to this change).
  - `node tests/e2e/checkout.e2e.mjs` (port 8131, foreground, `VITE_SUPABASE_URL=https://
    e2e-fake.supabase.co VITE_SUPABASE_ANON_KEY=e2e-dummy-key`) → **9/9 passed**, unchanged — proves the
    `restHandlers` addition to the harness didn't alter any existing behaviour.
  - `node tests/e2e/order-lifecycle.e2e.mjs` (same env, port 8131) → **9/9 passed**:
    - a mocked signed-in session loads the dashboard (shows the account email, doesn't redirect to
      `/auth`);
    - both mocked `orders` rows render;
    - "Cancel Order" appears for exactly one order — the one that's `placed` — and for none other;
    - clicking it, entering a reason and confirming calls `customer_cancel_order` exactly once, with
      `p_order_id` the placed order's id and `p_reason` the entered text;
    - the order's badge becomes "Cancelled" and the button disappears afterwards;
    - no horizontal overflow at 390px or 1440px.
  - Not in the task's required-evidence list, but I also spot-checked that the harness change doesn't
    regress the other suites: `node tests/e2e/search-and-filters.e2e.mjs` starts its own dev server
    correctly and runs (it doesn't use `restHandlers`/`rpcHandlers` at all, so my harness addition is
    inert for it either way), but under `timeout 300` it hit the timeout (`EXIT=124`) partway through
    the F-series category/brand/colour-filter checks, having already logged a large number of
    pre-existing `FAIL`s unrelated to orders (e.g. F02-F16, F21-F32: sidebar/brand/colour filters
    consistently showing all 21 products regardless of the filter applied — `src/lib/search.ts` /
    `CategoryListingPage.tsx` filter logic, nothing in this diff). The P03 task-issue commit
    (`46ec4b2`, "A2 SQL, A3 UI, **A4 e2e repair**") and the file-ownership table both assign that
    file's repair to Agent4, so I did not attempt to fix it or chase the timeout — flagging only so
    ORCH/Agent4 know it both times out and pre-fails broadly, independent of this branch.
- Acceptance criteria:
  1. ✅ `src/lib/orderStatus.ts` pure and fully unit-tested (every status, every legacy value, allowed/
     disallowed transitions, customer cancel rule).
  2. ✅ `OrdersManagement` has no direct `.update()` on `orders`; status buttons only for allowed next
     statuses; cancel reason dialog; payment actions present; history timeline shown; errors through
     `parseRpcError`.
  3. ✅ `UserDashboard` progress timeline; cancel only for `placed` with a confirm dialog; cancelled
     orders show their reason; legacy values display correctly via `normalizeOrderStatus`.
  4. ✅ `AdminDashboard` pending count follows the contract (`.in()` over the 5 active statuses).
  5. ✅ `parseRpcError` covers all new codes, with tests.
  6. ✅ `order-lifecycle.e2e.mjs` passes per the contract — session mocking via
     `sb-e2e-fake-auth-token` + `restHandlers` worked on the first reasonable attempt, so the
     component-test fallback wasn't needed.
  7. ✅ Layouts work at 390px/1440px, proven by e2e assertions (both `checkout.e2e.mjs` and
     `order-lifecycle.e2e.mjs` check `document.documentElement.scrollWidth` at both widths); no
     screenshots added since `docs/testing/**` is Agent4's file, not mine, and the contract accepts
     "an e2e assertion **or** screenshots".
- Unresolved issues / risks:
  - I have not seen Agent2's actual SQL for `admin_set_order_status`, `customer_cancel_order` or
    `admin_set_payment_status` — only the contract text. The RPC call sites use exactly the parameter
    names/shapes the contract specifies (`p_order_id`, `p_new_status`, `p_note` / `p_reason`) and read
    `order_status`/`payment_status` off the RPC's returned jsonb, falling back to the status I asked
    for if the field is absent. If Agent2's actual return shape differs, only these call sites need
    adjusting.
  - `OrdersManagement`'s per-order history fetch is lazy (on first expand) and not auto-refreshed on
    an interval; after a status/payment change on an already-expanded order I explicitly re-fetch its
    history, so this only matters if two admins are editing the same order concurrently in different
    tabs — a corner case the contract doesn't call out.
  - The admin cancel dialog's reason is optional (the RPC's `p_note` has a default of `NULL`); if ORCH
    wants cancellation reasons to be mandatory for admins, that's a one-line change
    (`disabled={cancelSubmitting || !cancelReason.trim()}` on the Confirm button).
- Dependencies or requests for other agents / ORCH:
  - Needs Agent2's three Phase 3 RPCs to exist (staging) to be exercised against a real backend; until
    then this is verified against the fake-Supabase harness, unit tests and the PGlite-tested SQL
    contract only.
  - Agent4: `tests/e2e/search-and-filters.e2e.mjs` has pre-existing failures (search relevance / price
    slider) unrelated to this branch — see "Test results" above.

## HANDOFF T-P06-A3-01  (2026-11-18)
- Status: READY_FOR_REVIEW
- Branch: agent3/T-P06-A3-01-service-mgmt
- Base SHA → head commit SHA: ad96c11 → a8a28bf
- Worktree: E:\probikers\pro-bikers\.claude\worktrees\agent-a0fa2938c967fc55d
- Completed changes (file → what changed and why):
  - `supabase/sql/phase-06/001_service_status.sql` (new) — `service_requests` gets `cancelled_at`,
    `cancel_reason`, `approved_estimate_total`; a `CHECK` on `status` over the 8 values (NOT VALID
    then VALIDATE, same idiom as Phase 3's `001_order_status.sql`); `service_status_history`
    (`kind IN ('status','estimate','schedule')`, owner/admin SELECT-only RLS, no client writes);
    an idempotent backfill; and the `service_requests_guard_status` BEFORE UPDATE trigger (status,
    the three schedule columns, or `approved_estimate_total` changed by `anon`/`authenticated`
    raises `service_change_via_rpc_only`, bypassed only by the RPCs' own
    `set_config('probikers.allow_service_change', 'on', true)`).
  - `supabase/sql/phase-06/002_service_rpcs.sql` (new) — `service_estimates` table (+ a unique
    partial index enforcing "at most one pending estimate per request", owner/admin SELECT-only
    RLS) and five `SECURITY DEFINER` RPCs: `admin_set_service_status` (the contract's transition
    table; `awaiting-approval` always raises `use_estimate`; cancelling sets `cancelled_at`/
    `cancel_reason`), `admin_create_estimate` (validates 1-30 items with a non-empty description
    and non-negative amount, computes the total server-side, supersedes any pending estimate,
    increments `version`, moves status to `awaiting-approval`), `customer_decide_estimate`
    (approve → `approved_estimate_total` set + `in-service`; reject → `ready` with the contract's
    verbatim history note), `customer_cancel_service` and `customer_reschedule_service` (both gate
    on the current slot's start being ≥24h away via `service_slots.start_time` in Asia/Kolkata;
    reschedule reuses `create_service_request`'s exact date/slot validation and advisory-lock key
    format, excluding the request's own row from the destination slot's capacity count). Every
    `RAISE EXCEPTION` uses the contract's `<code>[:<detail>]` / `ERRCODE = 'P0001'` style; every
    function `REVOKE`s PUBLIC before granting.
  - `supabase/sql/phase-06/README.md` (new) — apply order/rollout (mirrors Phase 3's), three
    flagged assumptions (see "Unresolved issues" below), smoke tests, rollback order.
  - `src/test/sql/phase06.test.ts` (new) — 49 cases on PGlite via `createSupabaseDb`/`readSql` from
    `supabaseDb.ts` (untouched): idempotency; every admin transition (happy paths, 8 disallowed,
    `use_estimate`, `invalid_status`, `request_not_found`, `not_authorized`); the estimate flow
    (create, supersede+version bump, reject-from-disallowed-status, malformed items, approve,
    reject-with-note, non-owner, anon, already-decided, bad decision); cancel and reschedule both
    inside and outside the 24h window, legacy rows with no `scheduled_date`, reschedule capacity
    (including self-exclusion), weekday-only and past-date rejection, unknown slot, wrong status,
    non-owner, anon; the guard trigger (status/schedule/total columns, and that unrelated columns
    are unaffected); `service_status_history`/`service_estimates` RLS; the backfill. All 24h-rule
    dates are built from the **database's own `now()`** (`extract(epoch FROM now())`), never
    `Date.now()`/the current calendar day, per the task's instruction — see the file's date
    helpers (`dbNowMs`, `nextWeekdayIst`, `nextWeekendIst`).
  - `src/lib/serviceStatus.ts` (new) — pure logic, mirrors `orderStatus.ts`'s shape:
    `normalizeServiceStatus`, `allowedAdminServiceTransitions`, `canCreateEstimate`,
    `canCustomerCancelService`/`canCustomerRescheduleService`, `isAtLeast24hAway` (pure,
    Asia/Kolkata, takes `nowMs` as a parameter so it's deterministic to test), `istDateString`,
    `isBookableWeekday`, `serviceStatusProgress`/`SERVICE_PROGRESS_STEP_COUNT`, and
    `sumEstimateItems`/`isValidEstimateDraft` for the estimate builder's live total.
  - `src/test/serviceStatus.test.ts` (new) — 27 unit tests covering all of the above, including the
    24h boundary (exactly 24h away counts as allowed) and the IST-vs-UTC date-rollover case.
  - `src/lib/supabase.ts` — new `// ---- Phase 6 types ----` section at the end of the file:
    `ServiceStatusHistory`, `ServiceEstimateItem`, `ServiceEstimate`, and a second `ServiceRequest`
    interface declaration (merged by TypeScript with the Phase 2 one via declaration merging) that
    adds `cancelled_at`/`cancel_reason`/`approved_estimate_total` without touching the original
    block. **One flagged, in-place exception**: `ServiceRequest.status`'s existing literal union
    needed `'cancelled'` added on its own line, because TypeScript's interface merging requires a
    property redeclared across merged blocks to have an *identical* type — a second, divergent
    `status` member is a compile error, not a widening. Commented in place at both ends.
  - `src/lib/cart.ts` — one new contiguous `case` block (8 codes: `request_not_found`,
    `use_estimate`, `invalid_estimate`, `estimate_not_pending`, `invalid_decision`,
    `too_late_to_change`, `cannot_reschedule`, `service_change_via_rpc_only`) plus a comment
    flagging that `customer_cancel_service`/`admin_set_service_status` intentionally reuse Phase
    3's `cannot_cancel`/`invalid_transition` code strings per the contract, so those two cases were
    **not** duplicated (duplicate `case` labels are an ESLint error, and only the first match would
    ever run anyway) — the existing Phase 3 "order"-worded message surfaces for a disallowed
    service cancel/transition too. Cosmetic only (the UI hides the control when disallowed; the
    toast only fires on a stale page or a race), documented in the SQL README for ORCH to
    generalise at integration.
  - `src/test/cart.test.ts` — added the 8 new codes to the shared "non-empty message" list, a new
    test asserting all 8 give distinct, non-fallback messages, and a test that `cannot_reschedule`
    splits on `:` the same way `cannot_cancel` does.
  - `src/components/admin/ServicesManagement.tsx` — rewritten: no more direct
    `.from('service_requests').update(...)`. Status buttons come from
    `allowedAdminServiceTransitions` (+ a separate "Create Estimate" button when
    `canCreateEstimate`, + a cancel-with-reason dialog mirroring `OrdersManagement.tsx`'s). A new
    estimate-builder dialog (add/remove line items, live total via `sumEstimateItems`, "Send"
    disabled until `isValidEstimateDraft`) calls `admin_create_estimate`. Two new per-request,
    lazy-fetched (on expand) history sections: `service_estimates` (version/status/total/items)
    and `service_status_history` (reusing the `OrdersManagement.tsx` history-line pattern). The
    slot is shown as its time label (fetched from `service_slots`, falling back to the Phase 2
    seed's static labels if the fetch fails) — never the raw `slot-N` id. The `document.write`
    injection the contract warned about was **not present** in this file (that P0 was already
    closed in T-P02-A3-01's `getServiceFileUrl` rewrite) — nothing to remove.
  - `src/components/services/EstimateApproval.tsx` — rewired: takes a real `ServiceEstimate` (line
    items, total, note) instead of a hardcoded `estimatedCost` number; "Approve"/"Reject" call
    `supabase.rpc('customer_decide_estimate', ...)` directly (decision `approve`/`reject`), report
    the server's new status via `onDecided`, and surface RPC errors through `parseRpcError`.
  - `src/components/services/ServiceStatusTracker.tsx` — added `'cancelled'` to `ServiceStage`
    with its own early-return panel (mirrors the existing `'denied'` one); the progress-bar index
    now comes from `serviceStatusProgress` (returns `null` only for `denied`/`cancelled`, both
    already handled before the index is used), so the width can never go negative.
  - `src/pages/UserDashboard.tsx` (**service-requests section only** — the orders section, its
    `cancelTarget`/`cancelReason`/`confirmCancelOrder`, and its JSX are untouched; verified by
    diffing hunk-by-hunk against the pre-edit file). New, distinctly-named state
    (`pendingEstimateByRequest`, `slotInfoById`, `serviceCancel*`, `reschedule*`) so it can never
    collide with Agent4's orders-section state in the same file. `fetchData` gained two more
    `Promise.allSettled` entries (`service_estimates` where `status='pending'`, `service_slots`)
    — **the only touch to shared, non-service-section code** (see "Dependencies" below); the
    existing `enquiries`/`orders`/`service_requests` fetches are unmodified. The service-requests
    list now: shows the pending estimate through `EstimateApproval`; shows Cancel/Reschedule
    buttons only when `canCustomerCancelService`/`canCustomerRescheduleService` **and** the current
    slot is ≥24h away (`isAtLeast24hAway`); shows the 24h-rule message (via `parseRpcError`,
    so the wording stays centralised) when a request is status-eligible but time-blocked; shows
    the cancellation reason for cancelled requests; and adds two new `Dialog`s (cancel-with-reason;
    reschedule, reusing `BookingCalendar` + `TimeSlotSelector` exactly as the contract specifies)
    appended after the existing orders Cancel dialog, before `</PageShell>`.
  - `tests/e2e/service-lifecycle.e2e.mjs` (new) — see "Test results" below.
- Files touched outside the permitted list: none.
- Test results (command → result):
  - `npm test` → **217 passed** (whole suite; +49 in the new `phase06.test.ts`, +27 in the new
    `serviceStatus.test.ts`, cart.test.ts +2 tests to 44).
  - `npx tsc -p tsconfig.app.json --noEmit` → clean, no errors.
  - `npx eslint .` → **39 errors** (6 warnings); within the 41-error budget and no new errors in any
    file this task touched (confirmed per-file: `ServicesManagement.tsx` has exactly 1 error, a
    pre-existing `catch (err: any)` present unchanged since before this task — verified against
    `git show ad96c11:src/components/admin/ServicesManagement.tsx`; every other touched file is
    lint-clean).
  - `npm run build` → succeeds (same pre-existing "chunk larger than 500kB" advisory as before,
    unrelated to this change).
  - `VITE_SUPABASE_URL=https://e2e-fake.supabase.co VITE_SUPABASE_ANON_KEY=e2e-dummy-key
    TEST_BASE_URL=http://localhost:8171 timeout 600 node tests/e2e/service-lifecycle.e2e.mjs` →
    **14/14 passed**: a mocked signed-in session with one `awaiting-approval` request (a pending
    estimate), one far-future `received` request, and one `received` request scheduled later today;
    asserts the estimate's real line items/total render (not a hardcoded number); "Approve Service"
    calls `customer_decide_estimate` exactly once with the right estimate id and decision; the card
    disappears and the tracker shows "In Service" afterward; "Cancel Request"/"Reschedule" each
    appear exactly once (only for the far-future `received` row — not the `awaiting-approval` one,
    not the near-future one); the 24h-rule explanation renders for the near-future row; no
    horizontal overflow at 390px/1440px. Ran on port **8171** in the foreground, confirmed no
    leftover `LISTENING` process on that port afterward (both before and after every run in this
    session).
  - Same env/port, `node tests/e2e/order-lifecycle.e2e.mjs` (covers the same `UserDashboard.tsx` I
    touched, orders section — Agent4's screen) → **9/9 passed**, unchanged from before this task,
    confirming the service-section edits (new state, two new `Promise.allSettled` entries, new
    dialogs) didn't regress the orders flow.
  - No other existing e2e file references `ServicesManagement`/`BookingCalendar`/
    `TimeSlotSelector`/`EstimateApproval`/`service_requests` (checked with `grep -rl`), so no further
    e2e re-runs were required per the task's "every existing e2e file you touch or that covers
    screens you changed" rule.
- Acceptance criteria (Phase 6 section + Shared rules, phase-04-06-07-contract.md):
  1. ✅ SQL in `supabase/sql/phase-06/`, idempotent, commented ROLLBACK, RLS, data-impact notes,
     README with rollout — all proved in PGlite (49 cases, re-applied twice for idempotency).
  2. ✅ Every `SECURITY DEFINER` function `SET search_path = public` and `REVOKE`s PUBLIC before
     granting; errors use `RAISE EXCEPTION '<code>[:<detail>]' USING ERRCODE = 'P0001'`.
  3. ✅ `service_requests_guard_status` blocks direct status/schedule/total writes by
     `anon`/`authenticated`, including an admin's own `.update()`; doesn't block unrelated columns.
  4. ✅ `ServicesManagement.tsx`: allowed-transition-only buttons, estimate builder with live total,
     estimate + status history, slot shown as its label, no direct `.update()`.
  5. ✅ `UserDashboard.tsx` service section: pending estimate via (rewired) `EstimateApproval`,
     Approve/Reject → `customer_decide_estimate`; Cancel/Reschedule gated on status + 24h, reusing
     `BookingCalendar`/`TimeSlotSelector` + `get_slot_availability`; 24h-rule message when blocked.
  6. ✅ `ServiceStatusTracker.tsx` handles `denied` and `cancelled` with no negative progress width.
  7. ✅ `src/lib/supabase.ts`/`src/lib/cart.ts` additions are in my own section/block (one flagged,
     justified exception on the `status` union — see above); ORCH can resolve any conflict there.
  8. ✅ 49 PGlite cases cover every item the contract's "Must-test" list asks for, including dates
     built relative to the database's `now()`.
- Unresolved issues / risks (all flagged in `supabase/sql/phase-06/README.md` too):
  - **`invalid_transition:<status>->estimate`** — the contract names the code family for
    `admin_create_estimate`'s disallowed-status case but not a literal `<to>` token (there's no
    "next status," only "create an estimate"); I used the literal word `estimate`.
  - **`cannot_reschedule:<status>`** — the contract states the condition
    (`customer_reschedule_service` requires `received`) but, unlike `customer_cancel_service`'s
    explicit `cannot_cancel:<status>`, never names its error code. I mirrored the existing
    `cannot_<verb>:<status>` shape. If ORCH/the owner wants a different code, it's a one-line
    change in `002_service_rpcs.sql` plus its `cart.ts` case and the two tests that assert it.
  - **Shared error codes with Phase 3** (`cannot_cancel`, `invalid_transition`) — see "Completed
    changes" (`cart.ts`) above. The contract explicitly specifies this reuse; I didn't invent it,
    but the resulting generic message wording ("order"-worded) is imprecise for the service
    context. Low severity (UI hides the control when disallowed) but worth a wording pass at
    integration.
  - I have not seen Agent2's/anyone else's actual Phase 4 or Phase 7 SQL (written in parallel, per
    the contract) — nothing in this branch depends on either, and `src/test/sql/phase06.test.ts`
    applies only Phase 2 + Phase 3 + Phase 6, matching what's actually in this tree.
  - `fetchData` in `UserDashboard.tsx` is shared infrastructure for both the orders and the
    service-requests sections; my two new `Promise.allSettled` entries are purely additive (no
    existing line changed), but if Agent4 also touches `fetchData` in parallel, ORCH will need to
    merge both sets of additions into the same function by hand.
- Dependencies or requests for other agents / ORCH:
  - ORCH: please reconcile the `fetchData` function in `UserDashboard.tsx` if Agent4's Phase 7 task
    also extends it (see "Unresolved issues" above) — both sides' changes are additive new
    `Promise.allSettled` entries plus new `setX` calls, so a manual three-way merge should be
    mechanical.
  - ORCH: a wording pass on `parseRpcError`'s `cannot_cancel`/`invalid_transition` messages (shared
    between Phase 3 orders and Phase 6 service requests) would remove the "order"-worded message
    leaking into a service-request toast — see "Unresolved issues".
  - Needs Phase 4/Phase 7's SQL (built in parallel) to be combined and re-tested together by ORCH at
    merge, per the contract's note under Phase 7's "Must-test" list.

## HANDOFF T-P08-A3-01  (2026-11-18)
- Status: READY_FOR_REVIEW
- Branch: agent3/T-P08-A3-01-community
- Base SHA -> head commit SHA: cf72208 -> (committed together with this handoff, see the branch tip)
- Completed changes (file -> what changed and why):
  - `src/hooks/useCommunityEvents.ts` -> removed `DEFAULT_EVENTS` and the `localStorage` override/fallback.
    `community_events` is now the only source of truth; the hook returns `{ events, loading, error, refetch }`,
    where `error` is set (and `events` cleared) only when the fetch itself fails, distinct from a legitimate
    zero-row result.
  - `src/pages/Community.tsx` / `src/components/community/NextUpEvents.tsx` -> threaded the new `error` through
    to the "Next up" section, which now shows a dedicated red error panel on fetch failure, separate from the
    existing "No upcoming events at this moment." empty state (CommunityHero/RideFormats already degraded
    cleanly on an empty list, so neither needed a change).
  - `src/components/community/EventDetail.tsx` -> added ride sign-up persistence. On mount (signed-in only) it
    reads the caller's own `event_registrations` row directly (RLS already scopes SELECT to own rows or admin,
    per the contract); the Register tab shows either a "Register for this Event" button
    (`rpc('register_for_event', {p_event_id})`) or, once registered, a "You're registered" badge plus a
    "Cancel Registration" button (`rpc('cancel_event_registration', {p_event_id})`). A logged-out click
    redirects to `/auth?redirect=%2Fcommunity` instead of calling the RPC. Errors go through `parseRpcError`.
  - `src/components/admin/EventsManagement.tsx` -> removed every `localStorage` read/write and the
    merge-with-DB pattern. Create/delete now report the real Supabase error
    (`toast.error(error.message)`) instead of a blind "created/removed successfully", and never fall back to a
    local-only event. Added a "Participants" disclosure per event that calls
    `rpc('admin_event_registrations', {p_event_id})` and shows the registered count/list (name + email), with
    its own loading/error state.
  - `src/components/admin/SalesManagement.tsx` -> the `.or()` filter-injection defect at the old line 74 (raw
    search text interpolated into a PostgREST `.or()` string) is fixed by routing the search term through the
    new `buildOrIlikeFilter(["name","brand"], query)` before calling `.or()` (skipped entirely when the
    sanitised term is empty).
  - `src/lib/postgrestFilter.ts` (new) + `src/test/postgrestFilter.test.ts` (new) -> `sanitizeOrLikeTerm` (strips
    `,()%_`) and `buildOrIlikeFilter`, with tests including an explicit injection-payload case.
  - `src/pages/UserDashboard.tsx` -> added only a new "My Profile" section (its own state block, its own
    `fetchProfile`/`handleSaveProfile`, inserted between the header and "My Orders") that lets the customer edit
    `full_name` (2-100 chars, validated client-side) via a direct `.update()` on their own `profiles` row (RLS
    allows it), with inline success/error states. The existing orders and services sections, and `fetchData`,
    are untouched.
  - `src/lib/cart.ts` -> own Phase 8 block in `parseRpcError`: `event_not_found`, `registration_not_found`
    (`not_authenticated`/`not_authorized` are already handled and reused, per the contract).
  - `src/lib/supabase.ts` -> own Phase 8 block: `EventRegistration`, `EventRegistrationParticipant`,
    `EventRegistrationResult` types for the Slice C table/RPCs.
  - `src/test/cart.test.ts` -> added the two new codes to the existing "every documented code" test plus a
    dedicated distinct-message test, following the file's existing per-phase pattern.
  - `tests/e2e/community.e2e.mjs` (new) -> reuses the session-seeding and `restHandlers`/`rpcHandlers` pattern
    from `order-lifecycle.e2e.mjs`. Asserts: no hardcoded default event names ever appear; the empty state shows
    when `community_events` returns zero rows; a signed-in Register click calls `register_for_event` with the
    right `p_event_id` and then shows "You're registered" (plus a bonus cancel-RPC check); a logged-out click
    redirects to `/auth` with a `redirect` param and never calls the RPC; no horizontal overflow at 390px/1440px.
- Files touched outside the permitted list: none.
- Test results (command -> result):
  - `npm test` (full `vitest run`) -> 21 files, 390/390 passed.
  - `npx tsc -p tsconfig.app.json --noEmit` -> clean, no errors.
  - `npx eslint .` -> 33 errors, 7 warnings (limit was 39; all 33 errors are pre-existing, in files I did not
    touch -- none in my changed files).
  - `npm run build` -> succeeds (`vite build`, chunk-size warning only, pre-existing).
  - `node tests/e2e/community.e2e.mjs` (port 8172, `VITE_SUPABASE_URL=https://e2e-fake.supabase.co
    VITE_SUPABASE_ANON_KEY=e2e-dummy-key TEST_BASE_URL=http://localhost:8172`) -> 13/13 passed.
  - `node tests/e2e/order-lifecycle.e2e.mjs` -> 9/9 passed (unchanged by my work).
  - `node tests/e2e/service-lifecycle.e2e.mjs` -> 14/14 passed (unchanged by my work).
  - Also ran (screens I touched): `node tests/e2e/delivery.e2e.mjs` -> 19/19 passed;
    `node tests/e2e/asset-loading.e2e.mjs` (covers the Community hero) -> 32/32 passed.
- Acceptance criteria (Slice B, docs/orchestration/phase-08-contract.md):
  1. DONE -- Community events: `DEFAULT_EVENTS` removed, `localStorage` override/fallback removed, proper
     empty/error state shown.
  2. DONE -- Admin EventsManagement reports real success/failure; no local-only events.
  3. DONE -- Ride sign-up persistence UI: Register/Cancel via the named RPCs, login required with redirect,
     admin participant count/list via `admin_event_registrations`.
  4. DONE -- Customer profile section in `UserDashboard.tsx`, new section only, direct `profiles` update,
     success/error states.
  5. DONE -- `SalesManagement.tsx` filter-injection defect fixed via `src/lib/postgrestFilter.ts`, with unit
     tests.
- Unresolved issues / risks:
  - I have not seen Agent2's actual Slice C SQL (`event_registrations`, `register_for_event`,
    `cancel_event_registration`, `admin_event_registrations`) -- it is being built in parallel. I called the
    RPCs exactly as named in the contract and mocked them in `community.e2e.mjs`; nothing here depends on the
    SQL's actual shape beyond the contract's description (upsert-idempotent register, `{event_id, status}`
    return, admin participant rows with `full_name`/`email`). If the real RPC's error codes or return shape
    differ, only `EventDetail.tsx`'s two handlers, `EventsManagement.tsx`'s `toggleParticipants`, and the two
    `parseRpcError` cases need to change.
  - `EventDetail.tsx` reads `event_registrations` directly (`select("status").eq("event_id",...).eq("user_id",
    ...).maybeSingle()`) to show initial Register/Cancel state, since the contract gives no "get my
    registration status" RPC. This relies on Slice C's stated RLS ("SELECT for your own rows, or admin"); if
    ORCH/Agent2 decides SELECT should also be RPC-only, this one query needs to move behind a new RPC.
  - The lint baseline in this tree (base cf72208) is 33 errors, not the 44 mentioned in `CLAUDE.md`'s
    2026-10-23 snapshot -- the gap is pre-existing, from phases merged since then; I made no eslint-relevant
    change in any file with an error.
- Dependencies or requests for other agents / ORCH:
  - Needs Agent2's Slice C SQL (`supabase/sql/phase-08/001_event_registrations.sql`) merged alongside this
    branch before the Register/Cancel/admin-participants UI can be exercised against a real database; nothing
    in this branch blocks on it functionally since every RPC is mocked in tests.
  - Slice A (storefront hygiene) and Slice C (accounting CSV) own disjoint files; I saw no overlap with this
    branch's file list.
