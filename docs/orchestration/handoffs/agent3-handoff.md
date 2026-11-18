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
