# Phase 8 contract: integrations, storefront hygiene, remaining audit defects (ORCH, 2026-11-18)

Base: the `integration/P03` tip, which contains Phases 2-7 and the security hotfix. Three parallel vertical slices.
Owner requirement: **no known bugs left.** If something here is wrong or impossible, record it in the handoff; do not invent an interface.

## Owner decisions (2026-11-18)
- **Zoho Books:** build a **CSV export now**. The automatic API push waits until the accountant answers the 12 questions in `docs/research/zoho-books-inventory-evaluation.md` §1.
- **WhatsApp number:** undecided. Use **one** central placeholder everywhere, and remind the owner.
- **Pickup address:** take it from the Contact page. Centralise the store's details so the owner edits one file.

## Shared rules
- These are the same as Phases 4/6/7. SQL goes in `supabase/sql/phase-08/` (only Slice C needs SQL), as idempotent files with ROLLBACK, a README and PGlite tests.
- **Every new SECURITY DEFINER function must `REVOKE EXECUTE ... FROM PUBLIC, anon, authenticated` before granting.** If it is client-callable, add it to the allowlist in `src/test/sql/functionGrants.test.ts` (the only edit allowed in that file) and add your file to its `STACK`.
- Lint must stay at **39 errors or fewer**, and every existing unit and e2e test must keep passing.
- e2e: run with `VITE_SUPABASE_URL=https://e2e-fake.supabase.co VITE_SUPABASE_ANON_KEY=e2e-dummy-key TEST_BASE_URL=http://localhost:<port>`, in the foreground, with `timeout 600`. If a run crashes, kill vite on your port. Ports: Slice A **8153**, Slice B **8172**, Slice C **8163**. Never use 8080.
- `src/lib/cart.ts` `parseRpcError`: add your own error-code block. `src/lib/supabase.ts`: add your own types section.

---

## Slice A: Storefront hygiene (Agent1)
1. **Store details in one place.** Create `src/lib/storeInfo.ts` exporting `STORE` = `{ name, addressLine, city, region, country, phoneDisplay, whatsappNumber, whatsappUrl(text?) }`.
   - The address comes from the Contact page's current text.
   - `whatsappNumber` is `'919876543210'` with a `// TODO(owner): confirm the real WhatsApp number` comment, so it is an obvious placeholder.
   - **Replace every hard-coded WhatsApp number and store address** in `src/` with `STORE`. That covers the 16 files containing `919876543210` or `919884057575`, the Contact page and the CheckoutModal pickup text.
   - Add `src/test/storeInfo.test.ts`, which asserts that no file in `src/` (apart from `storeInfo.ts` itself) contains either number. Read the files with `node:fs` and mark the test `// @vitest-environment node`.
2. **Dead routes and empty sections:**
   - `/product/{component,apparel,accessory}/:id` currently always redirects. Route them to the real DB product page (`/db-product/:id`) with a `<Navigate replace>`. `src/App.tsx` is shared, but it is granted for this change only.
   - `HotDealsGrid`, `NewArrivalsGrid`, `SummerSaleBanner` and the Header mega-menu are built from the empty static `bikes`/`products` lists. Make them read `db_products` (published only, with the same `is_active` filter as the Shop), or hide a section cleanly when it has no data. No empty shells.
   - `ProductPage`'s static-bike branch and `ApparelAccessoryPage`'s static path must still compile and must never show a broken page.
3. **Security headers** in `vercel.json` (shared, granted): `Content-Security-Policy`, `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY` and `Permissions-Policy`.
   - The CSP must allow what the app actually uses: self, the Supabase project (`https://*.supabase.co`, `wss://*.supabase.co`), EmailJS (`https://api.emailjs.com`), Google Fonts, and images from `https:`, `data:` and `blob:` (product images are hotlinked from many CDNs).
   - Audit the code for every external origin and list them in `docs/security/csp.md`, with a note that the owner should check the browser console once after the deploy.
   - No `unsafe-eval`. `unsafe-inline` is allowed for styles only, if Tailwind or Framer Motion need it.
4. **`index.html`:** replace the Lovable leftover OG/Twitter meta with ProBikers values (title, description, and an `og:image` from `public/` if one exists; otherwise omit it). `index.html` is granted.
5. **Remove the unused `sendAdminNotification`** from `src/lib/emailjs.ts` (Phase 5's outbox replaces it), and the unused `VITE_EMAILJS_TEMPLATE_ID_ADMIN` reference. Update `.env.example` names to match.

**Ownership:** `src/lib/storeInfo.ts`, `src/test/storeInfo.test.ts`, every file that contains a WhatsApp number or store address (to swap in `STORE` **only**), `src/App.tsx` (product route redirects only), `src/components/home/HotDealsGrid.tsx`, `NewArrivalsGrid.tsx`, `SummerSaleBanner.tsx`, `src/components/Header.tsx`, `src/pages/ProductPage.tsx`, `src/pages/ApparelAccessoryPage.tsx`, `vercel.json`, `index.html`, `docs/security/csp.md`, `src/lib/emailjs.ts`, `.env.example`, `tests/e2e/storefront-hygiene.e2e.mjs` (new).
**Do not touch** `src/pages/Shop.tsx` or `src/pages/CategoryListingPage.tsx`. Another Agent1 task (T-P03-A1-02) owns them, so if a WhatsApp number appears in either, leave it and list it in the handoff.

---

## Slice B: Community, profile and admin defects (Agent3)
1. **Community events:**
   - remove the three hardcoded `DEFAULT_EVENTS` from the public list (`useCommunityEvents.ts`);
   - remove the `localStorage` override and fallback, so the database is the only source of truth;
   - show a proper empty or error state.
2. **Admin EventsManagement:** report real success or failure. No "created successfully" message when the insert failed, and no local-only events.
3. **Ride sign-up persistence:** the SQL is in Slice C's ownership; Slice B builds the UI.
   - On the event detail page, a "Register" button calls `rpc('register_for_event', {p_event_id})` and requires login (redirect to `/auth?redirect=...`). It shows "You're registered" and allows cancelling via `rpc('cancel_event_registration', {p_event_id})`.
   - Admin EventsManagement shows the participant count and list for each event (read `event_registrations`).
4. **Customer profile:** a profile section in `UserDashboard.tsx` lets a customer edit `full_name` (2-100 characters) with a direct update of their own `profiles` row (RLS allows it). Show success and error states.
5. **SalesManagement filter injection:** `SalesManagement.tsx:74` interpolates raw search text into `.or(...)`. Escape or whitelist it (strip `,()` and `%` wildcards, or switch to two `ilike` filters), and unit-test the sanitiser in `src/lib/postgrestFilter.ts`.

**Ownership:** `src/hooks/useCommunityEvents.ts`, `src/components/community/**`, `src/pages/Community.tsx`, `src/components/admin/EventsManagement.tsx`, `src/components/admin/SalesManagement.tsx`, `src/pages/UserDashboard.tsx` (new profile section only), new `src/lib/postgrestFilter.ts` with its test, new `src/lib/events.ts` with its test (if needed), `src/lib/cart.ts` and `src/lib/supabase.ts` (own blocks), and new `tests/e2e/community.e2e.mjs`.

---

## Slice C: Accounting CSV export and event-registration SQL (Agent2)
1. **SQL `supabase/sql/phase-08/001_event_registrations.sql`:**
   - `event_registrations(id uuid PK, event_id uuid FK community_events ON DELETE CASCADE, user_id uuid FK auth.users ON DELETE CASCADE, status text CHECK IN ('registered','cancelled') DEFAULT 'registered', created_at, updated_at, UNIQUE(event_id, user_id))`;
   - RLS: SELECT for your own rows, or admin; no client writes.
   - `register_for_event(p_event_id uuid)` requires auth (`not_authenticated`) and an existing event (`event_not_found`). It upserts back to `registered`, so it is idempotent. Returns `{event_id, status}`.
   - `cancel_event_registration(p_event_id uuid)` requires auth and an existing registration (`registration_not_found`).
   - `admin_event_registrations(p_event_id uuid)` is admin-only and returns the participants (name from `profiles.full_name`, plus email).
   - Grants follow the shared rule; add these to the allowlist test.
2. **SQL `002_accounting_export.sql`:**
   - `admin_accounting_export(p_from date, p_to date)` is admin-only (`not_authorized`). The range must be valid and at most 366 days (`invalid_range`).
   - It returns one row per **line** of every order **delivered** in the range (by `delivered_at`, Asia/Kolkata dates), with: order_number, delivered date, customer name, email, phone, payment method, payment status, product name, variant, quantity, unit price, line total and order total.
   - It also returns one row per **service request delivered** in the range, with: reference, date, customer, package, add-ons, and the approved estimate total or total_price.
   - Use `kind text` with values `order_line` or `service`.
3. **UI:** a new admin section "Accounting export" in `src/pages/AdminDashboard.tsx` (new section only) with `src/components/admin/AccountingExport.tsx`.
   - A date range picker (default: last month) and a "Download CSV" button.
   - The CSV is built client-side by a pure `src/lib/accountingCsv.ts` that follows the Zoho Books sales import column mapping in the evaluation doc §2.3 as closely as possible. Every unknown GST/HSN column is left blank, with a header note.
   - Unit tests cover CSV escaping (commas, quotes, newlines, **formula injection**: prefix `=`, `+`, `-` and `@` with `'`).
4. Add a README "Zoho next steps" section that lists the 12 owner questions and states that the push is pending.

**Ownership:** `supabase/sql/phase-08/**`, `src/test/sql/phase08.test.ts`, `src/test/sql/functionGrants.test.ts` (allowlist and STACK additions only), `src/components/admin/AccountingExport.tsx`, `src/pages/AdminDashboard.tsx` (new section only), `src/lib/accountingCsv.ts` with its test, `src/lib/cart.ts` and `src/lib/supabase.ts` (own blocks), and new `tests/e2e/accounting-export.e2e.mjs`.
