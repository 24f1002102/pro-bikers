# Agent3 tasks: E-commerce business workflows

Written by ORCH only. Append-only: new tasks go at the bottom and older blocks are never edited (except for a `Status` line update by ORCH).
Execute **only** the latest task whose status is `ISSUED`. If none is issued, do nothing and wait.

Default ownership: cart, checkout, orders, stock rules, service booking, admin workflows (full map in `../README.md` §3). The task's **Permitted files** list is authoritative.

## Task template
```
## <Task ID>: <title>
- Status: ISSUED | IN_PROGRESS | IN_REVIEW | DONE | CANCELLED
- Phase: P<nn>
- Assigned agent: Agent3
- Branch / worktree: agent3/<task-id>-<slug>  @  ../pro-bikers-wt/agent3  (base: <sha>)
- Objective:
- Context / references:
- Permitted files (create/modify):
- Read-only references:
- Forbidden: everything not listed above; .env values; live DB writes; merges; deploys
- Dependencies (task IDs that must be DONE first):
- Acceptance criteria:
  1.
- Required evidence: npm test · tsc --noEmit · eslint (no new errors) · npm run build · <e2e / 390px+1440px / SQL rollback>
```

---

## Tasks

## T-P02-A3-01: Variant-safe persistent cart, server-validated checkout and booking client
- Status: DONE (merged to integration/P02, see R-T-P02-A3-01-1)
- Phase: P02
- Assigned agent: Agent3
- Branch / worktree: agent3/T-P02-A3-01-cart-checkout (base: integration/P02)
- Objective: Close audit findings A3, A4 and A6 on the client, together with the related P1 cart, checkout and booking items. Call the RPCs exactly as specified in `docs/orchestration/phase-02-contract.md`. The database work runs in parallel (Agent2), so code against the contract and mock Supabase in tests.
- Context / references: `docs/orchestration/phase-02-contract.md` (authoritative), `docs/audit/phase-01-architecture-audit.md`
- Permitted files (create/modify): the Agent3 column of the contract's "Frontend ownership" table; a temporary `src/lib/serviceUploads.ts` shim (see below); `docs/orchestration/handoffs/agent3-handoff.md` (append only)
- Read-only references: `src/lib/upload.ts`. Agent2 is adding `uploadServiceFile` and `getServiceFileUrl` there in parallel. Import them **only** through a temporary shim `src/lib/serviceUploads.ts`, which declares both functions with the exact contract signatures and implements them minimally. ORCH replaces the shim with a re-export from `./upload` at merge. Do not edit `upload.ts`.
- Forbidden: everything not listed above; `.env` values; any connection to live or staging Supabase; running `scripts/*`; changing `package.json` or lockfiles (`npm ci` is allowed); merges, pushes, deploys; any change to Agent2's files; changing `tests/e2e/lib/harness.mjs` default behaviour (only an opt-in addition is allowed)
- Dependencies: none (parallel with T-P02-A2-01)
- Acceptance criteria:
  1. `src/lib/cart.ts` holds pure functions with unit tests in `src/test/cart.test.ts`:
     - `makeLineId(productId, variantKey)`;
     - add/merge by `lineId`;
     - update and remove;
     - `serialize`/`deserialize` with version `2`, which drops malformed or legacy (numeric-id) entries;
     - `applyRevalidation(items, rows)`, which updates prices and flags `unavailable` (missing or `is_active = false`) and `insufficient_stock` (using the same variant and 'Available on Order' rule as the contract);
     - `buildOrderPayload(items)`, which never includes a price;
     - `parseRpcError(message)`, which maps every contract error code to a customer-friendly message.
  2. `CartContext`:
     - `CartItem` is `{lineId, productId (uuid), variantKey|null, name, brand, image, size, color, price, quantity}`;
     - it hydrates from and persists to `localStorage` key `pb_cart_v2`, with every access in try/catch;
     - it exposes `revalidate()`, which queries `db_products` by id (`id, name, price, is_active, stock_quantity, stock_status, variant_stock, images`) and stores per-line `issues`.
  3. `hashId` is deleted everywhere.
     - Product pages pass `productId` (UUID) and the **resolved variant key**, meaning the exact key their existing code uses to look up `variant_stock`, or null when the product has no variants.
     - Choosing size M and then size L gives two lines.
     - The `setTimeout(updateQuantity...)` overwrite is replaced by `addItem(item, quantity)`.
     - `ApparelAccessoryPage` (a dead route that reads the empty static list) must not add items without a UUID.
  4. `CheckoutModal`:
     - It revalidates when opened and blocks submission while any line has an issue, showing a clear per-line message.
     - It calls `supabase.rpc('create_order', {p_items, p_customer, p_payment_method, p_idempotency_key, p_expected_total})`. The idempotency key comes from `crypto.randomUUID()`, is created once per checkout attempt and is reused on retry.
     - On `price_changed` or a stock error it re-runs revalidation.
     - On success it shows the `order_number`.
     - It contains **no** client stock writes, no static-list price fallback and no `user_id` retry.
  5. Booking (`ScheduleAppointment` and `components/services/*`):
     - photos and invoice go through `uploadServiceFile`;
     - the booking is submitted with `rpc('create_service_request', ...)`, sending the date as local `YYYY-MM-DD` and `slot_id`;
     - `TimeSlotSelector` disables slots using `rpc('get_slot_availability')`, falling back to all slots enabled if the RPC fails;
     - the success state shows the `reference`;
     - the displayed total may stay client-computed, but it is labelled as an estimate the server confirms, and the server's `total_price` is shown afterwards;
     - a failed upload stops the submission with a toast;
     - `alert()` validation is replaced with inline or toast messages.
  6. `UserDashboard` filters service requests by `user_id` (not email) and shows `order_number` when present.
     - `ServicesManagement` opens photos and invoices through `getServiceFileUrl`, in a new tab or an `<img>`. Remove the `document.write` injection.
     - `OrdersManagement` shows the order number, payment status and item variants. The status `<select>` does not change (that is Phase 3).
  7. `ReviewSection` reads from `product_reviews_public` and never selects email. Inserts are unchanged apart from validating the rating client-side (1-5).
  8. `src/lib/supabase.ts` types are updated for `Order` (`order_number`, `payment_status`, `items` with `product_id` and `variant_key`), `OrderItem` and `ServiceRequest` (`user_id`, `scheduled_date`, `reference`).
  9. e2e: `tests/e2e/checkout.e2e.mjs` uses an **opt-in** harness option that answers `POST /rest/v1/rpc/create_order` with a canned success and a `price_changed` error. It asserts:
     - two variants of one product make two cart lines;
     - the cart survives a reload;
     - the RPC request body contains no price fields;
     - the order number is shown.
     It also checks 390px and 1440px viewports (an assertion or screenshot paths). The existing e2e tests must still pass unchanged.
  10. No new lint errors. `tsc` is clean, `npm test` is green and `npm run build` succeeds.
- Required evidence: npm test · npx tsc -p tsconfig.app.json --noEmit · npx eslint <changed files> · npm run build · node tests/e2e/checkout.e2e.mjs · node tests/e2e/search-and-filters.e2e.mjs · node tests/e2e/unpublished-visibility.e2e.mjs. Commit on your branch and do not merge.

## T-P03-A3-01: Order lifecycle UI (admin actions, customer cancel, timelines)
- Status: ISSUED
- Phase: P03
- Assigned agent: Agent3
- Branch / worktree: agent3/T-P03-A3-01-order-lifecycle-ui (base: integration/P03 @ 94da434)
- Objective: Implement the "Frontend (Agent3)" section of `docs/orchestration/phase-03-contract.md`. The RPCs are built in parallel by Agent2, so code against the contract and mock them in tests.
- Context / references: `docs/orchestration/phase-03-contract.md` (authoritative), plus your Phase 2 work (`src/lib/cart.ts`, the e2e harness `rpcHandlers`)
- Permitted files (create/modify): the Agent3 column of the contract's ownership table; `docs/orchestration/handoffs/agent3-handoff.md` (append only)
- Forbidden: everything not listed above; `.env` values; any connection to any Supabase project; running `scripts/*`; changing `package.json` or lockfiles (`npm ci` is allowed); merges, pushes, deploys; any edit to `openPage` in the harness beyond the new opt-in `restHandlers` option
- Dependencies: none
- Acceptance criteria:
  1. `src/lib/orderStatus.ts` is pure and fully unit-tested: every status, every legacy value, allowed and disallowed transitions, and the customer cancel rule.
  2. `OrdersManagement` makes no direct `.update()` on `orders`. Status buttons appear only for allowed next statuses, cancelling requires a reason dialog, payment actions are present, a history timeline is shown, and errors go through `parseRpcError`.
  3. `UserDashboard` has the progress timeline. Cancel appears only for `placed`, with a confirm dialog. Cancelled orders show their reason. Legacy status values display correctly through `normalizeOrderStatus`.
  4. The `AdminDashboard` pending count follows the contract.
  5. `parseRpcError` covers all new codes, with tests.
  6. e2e `order-lifecycle.e2e.mjs` passes per the contract, or, if session mocking is infeasible, a precise written reason plus component tests that cover the same assertions.
  7. Layouts work at 390px and 1440px, with an e2e assertion or screenshots in `docs/testing/phase-03/`.
- Required evidence: npm test (whole suite) · npx tsc -p tsconfig.app.json --noEmit · npx eslint . (problem count must not exceed 42 errors) · npm run build · the e2e command (checkout.e2e.mjs and order-lifecycle.e2e.mjs) per the contract's e2e rules. Commit on your branch, append your handoff, and do not merge.

## T-P06-A3-01: Service management: status machine, estimates, cancel/reschedule (Phase 6)
- Status: ISSUED
- Phase: P06
- Assigned agent: Agent3
- Branch / worktree: agent3/T-P06-A3-01-service-mgmt (base: integration/P03 tip at issue time)
- Objective and acceptance criteria: the "Phase 6" section plus the "Shared rules" section of `docs/orchestration/phase-04-06-07-contract.md`. All of it is authoritative.
- Permitted files: the "Ownership" line of that section, plus your handoff file (append only).
- Forbidden: everything not listed; `.env`; any Supabase connection; `package.json` and lockfiles; another phase's SQL directory or functions; `harness.mjs`; merges, pushes, deploys.
- Required evidence: full `npm test` (including your PGlite test) · tsc · `npx eslint .` (at most 41 errors) · `npm run build` · your new e2e file plus every existing e2e file you touch or that covers screens you changed.

## T-P08-A3-01: Community, profile and admin defects (Phase 8 Slice B)
- Status: ISSUED
- Phase: P08
- Branch / worktree: agent3/T-P08-A3-01-community (base: integration tip at issue time)
- Objective and acceptance criteria: the "Shared rules" section plus "Slice B" in `docs/orchestration/phase-08-contract.md` (authoritative).
- Permitted files: that section's Ownership line, plus your handoff (append only).
- Forbidden: everything else; `.env`; any Supabase connection; package, lock and tsconfig files; merges and pushes.
- Required evidence: full npm test · tsc · eslint (at most 39 errors) · build · your e2e plus the existing e2e files that cover the screens you changed.
