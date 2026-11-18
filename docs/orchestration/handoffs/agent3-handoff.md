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

## HANDOFF P01-A3-T01  (2026-11-18)
_Transcribed verbatim by ORCH from the P01 subagent's final message. P01 workers were temporary subagents that did not write in the main checkout._

- Status: READY_FOR_REVIEW
- Branch: agent3/P01-A3-T01-commerce-audit
- Base SHA → head commit SHA: 616f52d → ff5b2381b15a9ccb2be84089be99aca50417239c
- Report: docs/audits/P01-A3-commerce-audit.md
- Files touched outside the permitted list: none (`git status --short` clean after the commit)
- Commands run → result summary: `git switch -c`; cat, sed and grep reads; report written; guessed line numbers fixed with sed; committed. No scripts, npm, dev server or tests. Static audit only.
- Acceptance criteria: 1 ✅ (six flows) · 2 ✅ (22-row client-trust table) · 3 ✅ (8 edge cases + 3.3b cart line identity) · 4 ✅ · 5 ✅ · 6 ✅ (26 findings). Caveat: guessed line numbers in ScheduleAppointment, CartDrawer and OrdersManagement were corrected; not every other cited line was re-checked.
- Top verified findings:
  - P0 F1: the order total and item prices are client-supplied and stored as-is; there is no CHECK on `total_amount` or `payment_method` (`CheckoutModal.tsx:20-24,73-99`; `supabase_schema.sql:91-92`).
  - P0 F2: browser stock deduction is select-then-update, ignores errors and is not atomic (`CheckoutModal.tsx:111-128`).
  - P0 F3/F4: open RLS on orders, service_requests and other customer tables; the admin login and audit-log identity are forgeable (`AdminLogin.tsx:7-8,34`; `activityLogger.ts:11-18`).
  - P1 F5: overselling is possible and hidden (`CheckoutModal.tsx:99,114-126`).
  - P1 F6: `variant_stock` is never decremented, and an admin re-save restores the units (`ProductsManagement.tsx:1076-1083`; `DBProductPage.tsx:154-165`).
  - P1 F7: cart lines are keyed by `id` only; `hashId` is the sum of character codes, so collisions are likely (not measured); variants merge (`DBProductPage.tsx:19-20`; `CartContext.tsx:34-36`).
  - P1 F8: the order insert and stock update are not transactional (`CheckoutModal.tsx:108-130`).
  - P1 F9: no order confirmation, status notice, cancellation or restock; `sendAdminNotification` has zero callers (`emailjs.ts:10-16`).
  - P1 F10: orders with no `user_id` are invisible to the customer, and the error is swallowed (`UserDashboard.tsx:80-83,94-96`).
  - P1 F11: a sale overwrites `db_products.price` with no start or end date; the `sales` table is read-only; discount maths differs (`SalesManagement.tsx:336-337` vs `DBProductPage.tsx:273-275`).
  - P1 F12: service requests are linked by typed email and have no `user_id`; price and status are client-set; no confirmation or slot capacity (`ScheduleAppointment.tsx:128-137`; `TimeSlotSelector.tsx:20-24`).
  - P1 F13: `EstimateApproval.tsx:18-31` uses `useState` only and is not imported anywhere.
  - P1 F14: no admin tab for `enquiries` (`AdminDashboard.tsx:24-31`).
  - P1 F16: reviews publish immediately (`ReviewSection.tsx:68-93`).
  - P2 F17: "Reply sent!" is shown after an email failure (`QueriesManagement.tsx:64-70`; `ReviewsManagement.tsx:66-69`).
  - P2 F26: the release-readiness report cites `BikeServicing.tsx:227`; the insert is actually at `ScheduleAppointment.tsx:137`.
- Security risks:
  - P0: anon-key price, stock and status tampering (if live policies match the repo).
  - P0: public customer PII.
  - P0: forgeable and erasable audit log.
  - P1: stored XSS via public bucket or base64 upload (Suspected; `ServicesManagement.tsx:69-90`; `upload.ts:166-181`).
  - P1: no rate limiting on public forms.
  - P2: duplicate orders on retry.
- Recommended fixes + dependencies:
  - Agent2: `place_order` and `cancel_order` RPCs; RLS with an admin role; sale start and end columns; service request `user_id`, estimate and capacity; an order status history table.
  - Agent3: checkout via the RPC; cart identity, caps, persistence and re-validation; admin cancel; notifications; estimate persistence; an Enquiries tab; review moderation.
  - Agent1: the related UI.
  - Agent4: e2e on the harness and RLS tests once staging exists.
  - ORCH decisions: RPC vs Edge Function, admin auth, rental scope.
- Unresolved issues / limitations: live RLS, migrations, EmailJS and hosting were not inspected; home grids, category pages, the Auth redirect and ReminderSettings were partly traced; hashId collision rate not measured; tests, build and lint not run.
