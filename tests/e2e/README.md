# Browser (e2e) tests

Puppeteer suites that run the real app against a **fake Supabase** (`lib/harness.mjs`). No test ever contacts a real
Supabase project. Product data comes from `tests/fixtures/catalogue.fixture.json`. Writes are refused unless a suite
mocks them explicitly (`rpcHandlers`, `restHandlers`, `writeHandlers`, `authHandlers` options of `openPage`).

## Running

The env vars are **required**. No `.env` is used, and the harness only intercepts requests to `*.supabase.co`:

```bash
VITE_SUPABASE_URL=https://e2e-fake.supabase.co \
VITE_SUPABASE_ANON_KEY=e2e-dummy-key \
TEST_BASE_URL=http://localhost:8193 \
node tests/e2e/<suite>.e2e.mjs
```

- Use **your own port** in `TEST_BASE_URL`, not 8080. The harness starts vite on that port, or **reuses whatever is
  already listening there**. If two runs share a port, one tests the other's code.
- Run suites **one at a time, in the foreground**. If a run crashes, kill the vite process on your port before retrying.
- `search-and-filters` takes about 10 minutes. The others take 1-2 minutes each.
- Some suites rewrite screenshots under `docs/testing/`. Revert them with `git checkout -- docs/testing` unless you
  meant to update them.

## Expected results

Every suite prints `PASS` / `FAIL` lines and ends with `N passed, M failed`; the exit code is non-zero on failure.
`search-and-filters` also prints `KNOWN` lines. The only accepted ones are **D01** and **D02**, which are catalogue
**data** issues (a few bikes have the wrong category, and one has no colour). They are fixed in the admin panel, not in code.

## Suites

| Suite | Covers |
|---|---|
| `route-sweep` | Every route in `src/App.tsx` at 390px and 1440px: no page or console errors, no horizontal overflow, exactly one `<h1>`, product pages don't bounce, 404 page |
| `search-and-filters` | Shop/category search, filters, sorting, price slider, similar products |
| `unpublished-visibility` | Unpublished products hidden everywhere, published ones shown |
| `checkout` | Variant-safe cart, persistence, server-validated checkout, price changes |
| `order-lifecycle`, `delivery` | Order statuses, cancel, dispatch, pickup, returns, tracking |
| `service-lifecycle` | Booking, estimates, cancel/reschedule |
| `inventory-admin`, `notifications-admin`, `accounting-export`, `email-outbox-flows` | Admin stock ledger, email outbox, CSV export |
| `community`, `storefront-hygiene`, `route-splitting`, `asset-loading` | Events, store info and headers, code splitting, image loading |
| `security-fixes` | Phase 9: open redirect, review moderation, neutral sign-up |
| `responsive-a11y` | Bike product pages have no overflow at 320/390/768/1440 (longest name); audited controls are at least 24x24 (WCAG 2.5.8); empty Contact/booking submits write nothing |
| `brand-gallery` | `/brand/:slug`: published bikes only, honest empty state, load-error state with retry (390/1440 screenshots) |
