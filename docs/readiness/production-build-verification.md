# Production build verification (Phase 10 prep)

**Date:** 2026-11-18 · **Commit:** `integration/P02 @ 2f3cace` (branch `parallel/P10-readiness-docs`) · **OS:** Windows 11, Node via npm
**Scope:** local verification only. No deploy, no Supabase connection. **No `.env` file was present in the worktree**, so all
`VITE_*` values were `undefined` at build time (the build still succeeds; see finding F6).

## 1. Results [Verified]

| Check | Command | Result |
|---|---|---|
| Install | `npm ci` | OK, 610 packages added in 22 s. Deprecation warnings only (`whatwg-encoding`, `abab`, `domexception`) |
| Build | `npm run build` (`vite build`, Vite 5.4.19) | **Pass** in 7.6 s, 2352 modules. Warning: chunk > 500 kB |
| Type-check | `npx tsc -p tsconfig.app.json --noEmit` | **Pass**, 0 errors |
| Unit tests | `npm test` (Vitest 3.2.4) | **Pass**: 4 files, **43 tests** (`example` 1, `servicing` 3, `search` 8, `search.catalogue` 31) |
| Lint | `npm run lint` (`eslint .`) | **Fail**: 50 problems, **44 errors**, 6 warnings, across 18 files in `src/`. Equal to the 44-error baseline (delta 0). `backups/` is ignored by `eslint.config.js` |

## 2. Bundle output [Verified]

| Artifact | Size | gzip |
|---|---|---|
| `dist/index.html` | 1.85 kB | 0.66 kB |
| `assets/index-*.css` | 174.66 kB | 28.69 kB |
| `assets/index-*.js` (**single JS chunk**) | **1,443.97 kB** | **419.95 kB** |
| `assets/sudhir_video-*.mp4` | **30,108 kB** | n/a |
| `assets/cool-bicycle-outdoors.jpg-*.jpeg` | **5,908 kB** | n/a |
| 3 images 1.00–1.06 MB, 10 images 0.80–0.95 MB | ≈ 11.8 MB together | n/a |
| **Total `dist/`** | **≈ 58 MB** (29 MB of it the mp4) | |

## 3. Warnings seen

1. Vite: `Some chunks are larger than 500 kB after minification` (the one JS chunk).
2. Tailwind: ambiguous arbitrary classes `duration-[240ms]`, `ease-[cubic-bezier(0.16,1,0.3,1)]`, `ease-[cubic-bezier(0.4,0,0.2,1)]`. Harmless but noisy.
3. Browserslist: `caniuse-lite` data is 17 months old (`npx update-browserslist-db@latest` would modify the lockfile, so it is an orchestrator decision).

## 4. Findings

| # | Finding | Severity | Evidence | Suggested owner / phase |
|---|---|---|---|---|
| F1 | **No code-splitting**: `src/App.tsx` has 0 `lazy(` imports, so every route, including the whole admin dashboard, ships in one 1.44 MB chunk (420 kB gzip) to every visitor | Medium (perf) | build output; `grep -c "lazy(" src/App.tsx` = 0 | Agent1, Phase 8 (route-level `React.lazy`, split admin) |
| F2 | **30 MB video and 5.9 MB JPEG bundled** into `dist/assets`; 13 more images ≥ 0.8 MB. Hurts first load on mobile and Vercel bandwidth | Medium | build output | Phase 8 asset optimisation (P08 asset-delivery branch exists) |
| F3 | Lint is red (44 errors). Release gate "lint to zero" is a Phase 9 target, not met | Low | lint log | Phase 9 |
| F4 | Admin credentials (`VITE_ADMIN_EMAIL`, `VITE_ADMIN_PASSWORD`) are referenced in `src/pages/AdminLogin.tsx:7-8` and `src/lib/activityLogger.ts:12`; Vite inlines `VITE_*` values into the JS, so any build made **with** a real `.env` contains them | **P0** (A1) | code refs; not re-checked against a real bundle here because no `.env` exists | Phase 2 (Agent2) removes them |
| F5 | `index.html` still carries Lovable preview `og:image` / `twitter:image` URLs (r2.dev, `lovable.app`) | Low | `index.html:15,20` | Phase 8 |
| F6 | **A build without env vars succeeds silently**: `src/lib/supabase.ts:6` calls `createClient(url || '', key || '')`. A Vercel deploy with missing variables would ship a broken site with no build failure | Medium | `src/lib/supabase.ts:3-6` | Recommend a build-time env check (Phase 10 implementation task, needs ORCH approval for `vite.config.ts`) |
| F7 | No `ErrorBoundary` anywhere in `src/`; a render error blanks the SPA | Medium | `grep -rl ErrorBoundary src` = none | See `monitoring-and-error-logging.md` |

## 5. Re-run procedure (for staging/production sign-off)

```bash
npm ci
npm run build                       # expect exit 0; record chunk table
npx tsc -p tsconfig.app.json --noEmit
npm test
npm run lint                        # record error count; new errors must be 0
node tests/e2e/search-and-filters.e2e.mjs   # fake-Supabase harness, no live writes
node tests/e2e/unpublished-visibility.e2e.mjs
```
For a release candidate also: build **with** the staging env set, then confirm the admin-credential strings are absent from
`dist/assets/*.js` (boolean check only; never print the values), and that `vercel build` / the Vercel preview uses the same Node major
as local (**[Pending Verification]**: Vercel project Node version unknown).
