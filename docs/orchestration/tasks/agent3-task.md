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

## P01-A3-T01: E-commerce workflow audit
- Status: **DONE** (2026-11-18). Report integrated to `main`; review in orch-review.md
- Phase: P01 (baseline audit, read-only)
- Assigned agent: Agent3
- Branch / worktree: `agent3/P01-A3-T01-commerce-audit` @ `C:/Users/HP/Desktop/pro-bikers-wt/agent3` (base: `616f52d`)
- Objective: document the current business workflows step by step, and every place the browser is trusted with business-critical values. **No code changes.**
- Context / references: `ARCHITECTURE.md` (Order placement, Admin flow, Email), release-readiness report §5–6, `TODO.md`
- Permitted files (create): `docs/audits/P01-A3-commerce-audit.md`
- Read-only references: `src/contexts/CartContext.tsx`, `src/components/{CartDrawer,CheckoutModal}.tsx`, `src/components/admin/**`, `src/components/services/**`, `src/pages/{BikeServicing,ScheduleAppointment,UserDashboard,AdminDashboard,Rental,SalesPage}.tsx`, `src/lib/emailjs.ts`
- Forbidden: changing any file other than the report; live Supabase reads or writes; reading or printing `.env` values; running seed, onboarding or admin scripts; installing new dependencies (`npm ci` is allowed)
- Dependencies: none (all four P01 audits run in parallel)
- Port: Vite and e2e only on `8083` (`TEST_BASE_URL=http://localhost:8083`)
- Required evidence: one commit containing only the report; the handoff lists the commands run and their summarised output
- Acceptance criteria:
  1. Sequence description (steps, file:line) for: add to cart → checkout → order insert → stock deduction; order status changes in admin; service booking → admin status → user tracker; sale pricing; rental enquiry; contact, product-question and review submission.
  2. A **client-trust table**: every price, total, discount, stock value or status computed or decided in the browser and then written to the database, with its risk.
  3. Edge cases with code evidence: variant stock vs `stock_quantity`, concurrent orders and overselling, partial failures, unpublished or inactive products in the cart, sale price expiry, and missing `user_id`.
  4. Gaps against a minimum viable commerce flow: cancellation and restock, order confirmation to the customer, and order history. **Payment gateway work is out of scope; note it only as an integration point.**
  5. Proposed P02+ workflow tasks, with dependencies on Agent2 (server-side logic) noted.
