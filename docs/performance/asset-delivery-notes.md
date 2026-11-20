# Phase 8: asset delivery notes

Branch `parallel/P08-asset-delivery`, based on `integration/P02` @ `2f3cace`. Date: 2026-11-18.

Scope: make images and heavy media load faster on pages that the concurrent Phase 2 work does not touch. No
dependencies were added. No forbidden or shared file was changed: `src/App.tsx`, `vite.config.ts`, `index.html`,
`package.json`, the product pages, cart, checkout, services and admin files were all left alone.

## 1. Audit

### Biggest assets (before)

| Asset | Size | Dimensions | Where used | Loaded on |
|---|---:|---|---|---|
| `src/assets/about/sudhir_video.mp4` | 30.1 MB | 1280×720, 125 s, 1.9 Mbit/s | `pages/About.tsx` | /about (`preload="metadata"`) |
| `src/assets/hero img pedeling.mp4` | 7.4 MB | 1920×1080 | `home/HeroSection.tsx` (not rendered anywhere, so not shipped) | none |
| `src/assets/cool-bicycle-outdoors.jpg.jpeg` | 5.9 MB | **5824×3264** | `community/JoinCta.tsx`, `community/RideFormats.tsx` | /community |
| `src/assets/Mountain_bike.png` | 2.8 MB | | `home/CategorySection.tsx` (not rendered anywhere) | none |
| `src/assets/probikers_storefront.jpg` | 1.06 MB | 1376×768 | `home/StoreShowcaseSection.tsx` | home |
| `src/assets/journey/rental-bikes.jpg` | 1.02 MB | 1200×896 | `home/ShopByCategory.tsx` | home |
| `src/assets/bike-servicing-hero.png` | 1.02 MB | 1024×576, opaque RGBA PNG | `pages/BikeServicing.tsx` (CSS background) | /bike-servicing |
| `src/assets/community-hero.png` | 946 KB | 1024×576, opaque RGBA PNG | `community/CommunityHero.tsx` (LCP) | /community |
| `src/assets/journey/{buy-bikes,service-bike,group-ride,bike-fit,shop-gear}.jpg` | 710–914 KB each | 1200×896 | `home/RideJourney.tsx`, `home/ShopByCategory.tsx`, community | home, /community |
| `src/assets/about/probikers_team_modern.png` | 889 KB | 1024×384, opaque RGBA PNG | `pages/About.tsx`, `community/HumansOfProBikers.tsx` | /about, /community |
| `src/assets/coastal_road_cyclist.jpg` | 862 KB | 1376×768 | `home/HomeHero.tsx` (**home LCP**), community | home, /community |
| `src/assets/sidebar_biker_banner.png` | 850 KB | 1024×1024 (JPEG data, `.png` name) | `pages/Shop.tsx` sidebar | /shop listings |
| `src/assets/service-full.png`, `service-checkup.png` | 925 / 800 KB | 1024×1024 | `components/services/ServicePackages.tsx` (**forbidden**) | /bike-servicing |
| `src/assets/reviewer-ramesh.png` | 723 KB | 640×640 RGB PNG | `community/HumansOfProBikers.tsx`, `home/TestimonialsSection.tsx` | /community |
| `src/assets/probikers-icon.png` | 457 KB | **1024×1024**, shown at 36 px | `community/RiderIdCard.tsx` | /community |
| `src/assets/about/*.jpg` (customers, awards, story) | 300–560 KB each | | `pages/About.tsx` | /about |
| `public/summer_sale_banner.png`, `burgh_white_tape.png`, `hero-bike.png` | 694 / 577 / 575 KB | | not referenced in `src/` or `index.html` | copied to `dist/` only |

The 76 MB `src/assets/` folder is mostly unused source material. Vite only emits what is imported, so the shipped total is
the `dist/` figure below.

### Loading behaviour found

- Home hero (`coastal_road_cyclist.jpg`) had no priority hint and no intrinsic size.
- Storefront photo (home), featured brand logos (home), most About images, the Shop sidebar banner, the Header sale
  thumbnail and the `/brands` logos loaded eagerly although they are below the fold or hidden.
- The 30 MB About video used `preload="metadata"`, so the browser opened the file as soon as /about loaded.
- Product cards already used `loading="lazy"` but decoded on the main thread.
- Supabase Storage image transformation (`/render/image/`) is **not** used anywhere in the repo, so no `srcSet`/`sizes`
  was added for product photos (we did not assume it is enabled on the project).
- The About video already has its `moov` atom at the start (fast start), so no remux was needed.

## 2. Changes

### Re-encoded assets (ffmpeg, already installed; same file names unless noted)

All JPEG re-encodes use ffmpeg `-q:v 2` (high quality), 4:2:0 chroma, metadata stripped. Fidelity was checked with
SSIM against the original: 0.983 to 0.990 for every file, which is visually indistinguishable at display size.

| Asset | Before | After | Change |
|---|---:|---:|---|
| `coastal_road_cyclist.jpg` (home LCP) | 861.5 KB | 261.4 KB | re-encoded, same 1376×768 |
| `probikers_storefront.jpg` | 1,060.7 KB | 386.3 KB | re-encoded |
| `journey/buy-bikes.jpg` | 909.5 KB | 277.3 KB | re-encoded |
| `journey/bike-fit.jpg` | 830.8 KB | 246.5 KB | re-encoded |
| `journey/shop-gear.jpg` | 710.0 KB | 167.1 KB | re-encoded |
| `journey/service-bike.jpg` | 913.7 KB | 285.2 KB | re-encoded |
| `journey/group-ride.jpg` | 877.8 KB | 270.5 KB | re-encoded |
| `journey/rental-bikes.jpg` | 1,024.2 KB | 362.7 KB | re-encoded |
| `cool-bicycle-outdoors.jpg.jpeg` | 5,908.0 KB | 377.0 KB | resized 5824→2400 px wide (still ≥1.6× a 1440 px viewport) |
| `sidebar_biker_banner.png` | 849.8 KB | 253.0 KB | re-encoded (file was already JPEG data) |
| `community-hero.png` → `community-hero.jpg` | 946.3 KB | 50.7 KB | PNG was fully opaque; converted, import updated |
| `bike-servicing-hero.png` → `.jpg` | 1,020.0 KB | 73.7 KB | same |
| `about/probikers_team_modern.png` → `.jpg` | 888.9 KB | 115.6 KB | same |
| `reviewer-ramesh.png` → `.jpg` | 723.0 KB | 131.9 KB | RGB PNG; converted |
| `probikers-icon.png` | 456.7 KB | 18.6 KB | resized 1024→256 px (shown at 36 px), alpha kept |
| `about/sudhir_video_poster.jpg` | new | 14.0 KB | first frame of the About video, used as its poster |

The four replaced PNGs were deleted; no other file in the repo referenced them (`grep` over `src`, `tests`, `scripts`,
`index.html`).

### Code

- **New helper `src/lib/image.ts`**: `imageLoadingProps({ priority })` returns
  `loading="lazy" decoding="async"` by default, and `loading="eager" decoding="async" fetchpriority="high"` for the LCP
  image. React 18.3 warns on the camel-cased `fetchPriority` prop, so the helper emits the lower-case attribute; this is
  the reason it exists. Unit-tested in `src/test/image.test.tsx` (including "no React warning").
- `home/HomeHero.tsx`: hero image gets `fetchpriority="high"`, eager, async decode, `width/height` 1376×768.
- `community/CommunityHero.tsx`: hero image gets `fetchpriority="high"`; imports the new JPEG.
- `home/StoreShowcaseSection.tsx`: storefront photo lazy + async, `width/height`.
- `home/FeaturedBrands.tsx`, `home/BrandsSection.tsx` (/brands): logos lazy + async.
- `pages/About.tsx`: all below-the-fold images lazy + async; `width/height` on the two `h-auto` images (timeline poster
  819×1024, team photo 1024×384) so anchor jumps (#timeline etc.) do not shift; video `preload="none"` plus a poster
  (the first frame, which is what `preload="metadata"` showed before), so the 30 MB file is only fetched on play.
- `pages/Shop.tsx`: sidebar banner lazy + async (it sits under the filters).
- `components/Header.tsx`: logo gets intrinsic `width/height` (640×80; CSS still sizes it); sale thumbnail in the
  dropdown is lazy.
- `DbProductCard.tsx`, `ProductCard.tsx`, `BikeCard.tsx`: `decoding="async"` added next to the existing `loading="lazy"`.
- `pages/BikeServicing.tsx`, `community/HumansOfProBikers.tsx`, `home/TestimonialsSection.tsx`: import paths for the
  converted JPEGs.

Visuals and layout are unchanged: class names were not touched, `width/height` attributes are overridden by the existing
Tailwind sizing, and screenshots at 390 px and 1440 px are in `docs/testing/asset-delivery/`. No animation code changed.

## 3. Before / after

`npm run build` (Vite 5.4), same commit apart from this change:

| | Before | After |
|---|---:|---:|
| `dist/` total | 60,454,758 B (57.7 MB) | 45,765,989 B (43.6 MB) |
| `dist/assets/` | 58,588,553 B | 43,899,784 B |
| JS `index-*.js` | 1,443.97 kB (gzip 419.95 kB) | 1,444.49 kB (gzip 420.21 kB) |
| CSS `index-*.css` | 174.66 kB (gzip 28.69 kB) | 174.66 kB (gzip 28.69 kB) |

Page-level image weight (local photos only; brand logos and product photos unchanged):

| Page | Before | After |
|---|---:|---:|
| Home: hero (LCP image) | 862 KB | 261 KB |
| Home: all 8 local photos (hero, 6 journey/category, storefront) | 7.19 MB | 2.26 MB, and the storefront and brand logos now wait until scrolled to |
| /community: all 13 local images it imports | ≈ 12.1 MB | ≈ 2.6 MB |
| /about: initial load | video metadata request on a 30 MB file + all images | no video bytes until play; images below the fold deferred |
| /bike-servicing hero background | 1.02 MB | 74 KB |

## 4. Evidence

| Command | Result |
|---|---|
| `npm test` | 5 files, **46 tests passed** (3 new in `src/test/image.test.tsx`) |
| `npx tsc -p tsconfig.app.json --noEmit` | exit 0, no errors |
| `npx eslint <16 changed/new .ts/.tsx files>` | 5 errors, 1 warning, **all pre-existing**: `Shop.tsx` 4× `no-explicit-any` + 1 `exhaustive-deps` warning, `DbProductCard.tsx` 1× `no-explicit-any`. The base versions (`git show 2f3cace:<file> \| npx eslint --stdin`) report the same 5 errors + 1 warning. New errors: **0**. The new files lint clean. |
| `npm run build` | success in ~9 s (same pre-existing ">500 kB chunk" warning) |
| `VITE_SUPABASE_URL=https://e2e-fake.supabase.co VITE_SUPABASE_ANON_KEY=e2e-fake-anon-key TEST_BASE_URL=http://localhost:8193 node tests/e2e/asset-loading.e2e.mjs` | **32 passed, 0 failed** |

The e2e test (`tests/e2e/asset-loading.e2e.mjs`, new; harness unchanged) runs at 390×844 and 1440×900 against the
fake Supabase with reduced motion emulated. It asserts: the home and community hero images are `eager` +
`fetchpriority=high` and load; the storefront photo is `lazy` and is **not requested** until scrolled into view, then
loads; featured brand logos are lazy; every shop card image is `lazy` + `async`; the About video is `preload="none"` with
a poster and its bytes are **not requested** on page load; no horizontal overflow on home, shop, about and community;
no page errors and no write attempts. The two `VITE_` values are placeholders needed only because a fresh worktree has no
`.env`; every `*.supabase.co` request is answered by the harness.

Screenshots: `docs/testing/asset-delivery/home-390.png`, `home-1440.png`, `shop-390.png`, `shop-1440.png`.

Note for QA: on Windows the harness's `stop()` does not always kill the Vite child it started (a stray
`vite --port 8193` was left after an aborted run and had to be stopped by PID). The harness is a forbidden file here, so
this is reported, not fixed.

## 5. Recommendations that need forbidden/shared files or owner approval

1. **Done in section 6.** **Route-level code splitting (`src/App.tsx`, shared).** All pages, including the admin dashboard, are in one
   1.44 MB JS chunk (420 kB gzip). `React.lazy` + `Suspense` per route, at least for `/admin*`, `/about`, `/community`,
   would cut the home page's JS substantially. Biggest remaining win.
2. **Done in section 6.** **Vendor chunking (`vite.config.ts`, shared).** `build.rollupOptions.output.manualChunks` for `react`, `gsap`,
   `framer-motion`, `@supabase/supabase-js`, Radix, so they cache across deploys.
3. **Preload the LCP image (`index.html` or a Vite plugin, shared).** `<link rel="preload" as="image" fetchpriority="high">`
   for the hashed hero URL would start the download before React mounts. Needs a build-time hook because the file name is hashed.
4. **Long-lived cache headers for `/assets/*` (`vercel.json`, shared).** `Cache-Control: public, max-age=31536000, immutable`
   for the hashed files (check what Vercel already sends on the live URL, which is [Pending Verification]).
5. **Re-encode the About video (owner approval: visible quality trade-off).** 30.1 MB at 1.9 Mbit/s. H.264 CRF 26 at
   720p (`ffmpeg -c:v libx264 -crf 26 -preset slow -movflags +faststart`) would likely be 8–12 MB. Now that it is
   `preload="none"` it only costs users who press play, so this is lower priority.
6. **Service package images (`components/services/**`, forbidden for this task).** `service-full.png` (925 KB) and
   `service-checkup.png` (800 KB) are JPEG data at 1024×1024; re-encoding in place would save about 1.3 MB on /bike-servicing.
   Leave for the owner of `components/services/` (Agent3) or a later phase.
7. **Product photos (`TrimmedProductImage.tsx` via forbidden product pages; Supabase Storage).** Product images come from
   Supabase Storage and external URLs at full resolution. If Supabase image transformation is enabled on the plan,
   `srcSet` with `/render/image/public/...?width=` would help listings most. Needs an owner decision (paid feature) and
   Agent2/Agent3 files.
8. **Remove unused files (owner approval).** `public/summer_sale_banner.png`, `public/burgh_white_tape.png`,
   `public/hero-bike.png` (1.8 MB) are not referenced in `src/` or `index.html` but are copied to every deploy. They may be
   referenced by URL from database rows (sale banners), so check before deleting. `src/assets/` also holds ~45 MB of
   un-imported material (`hero img pedeling.mp4`, `Mountain_bike.png`, backups); it does not ship but slows clones.
9. **Unused components.** `home/HeroSection.tsx`, `CategorySection.tsx`, `CommunitySection.tsx`, `DynamicSaleBanner.tsx`,
   `SummerSaleBanner.tsx`, `JoinTheRide.tsx`, `TestimonialsSection.tsx` are not rendered by any route. Removing them is
   housekeeping for the orchestrator to schedule.
10. **Modern formats.** WebP/AVIF would save a further 25–50% on the photos. ffmpeg here can write WebP, but Safari
    < 14 support and a format policy are owner decisions; JPEG was kept for zero-risk compatibility.

## 6. Route splitting and vendor chunks (branch `parallel/P08-route-splitting`, owner-cleared 2026-11-18)

### Changes
- `src/App.tsx`: every page except the home page (`Index`) is loaded with `lazyWithRetry` (React.lazy). The home
  page stays in the main bundle so the first visit needs no extra round trip. The route list itself is unchanged.
  Routes render inside `<RouteErrorBoundary resetKey={pathname}><Suspense fallback={<RouteFallback />}>`.
- `src/lib/lazyWithRetry.ts`: after a deploy, a tab that is already open asks for chunk files that no longer exist.
  On that specific error the page reloads **once** (a `sessionStorage` flag prevents loops) to pick up the new build.
  Any other error, or a second failure, goes to the error boundary.
- `src/components/RouteFallback.tsx`: a full-height loading indicator that fades in after 300 ms, so fast loads don't
  flash it, and only spins when motion is allowed. Also an error screen with a "Reload page" button, which clears
  when the visitor navigates elsewhere.
- `vite.config.ts`: `manualChunks` gives React/router, Supabase, Framer Motion, GSAP, Radix (and Recharts if it is
  ever used) their own chunks, so app-only deploys don't invalidate them in returning visitors' caches.

### Before / after (production build, base `1af3d35`)
| | Before | After |
|---|---|---|
| JS the home page downloads | 1,512.65 kB (437.80 kB gzip), 1 file | ≈1,002 kB (≈312 kB gzip): `index` 296 kB + 5 vendor chunks |
| Largest chunk | 1,512.65 kB | 296.17 kB (84.76 kB gzip) |
| Admin dashboard code | in every visitor's bundle | own 154 kB chunk, only on `/admin/dashboard` |
| "Chunk larger than 500 kB" warning | yes | none |

The vendor chunks the home page loads (`vendor-react`, `-radix`, `-supabase`, `-motion`, `-gsap`) are all used on the
home page today. Making GSAP/Framer Motion lazy within the home page would be a separate, riskier change.

### Evidence
- `npm test`: 21 files, 386 tests pass, 7 of them new (`src/test/lazyWithRetry.test.tsx`).
- `npx tsc -p tsconfig.app.json --noEmit`: clean.
- `npm run lint`: 39 errors / 7 warnings, the same as base `1af3d35`. `npx eslint` on the changed files: 0 problems.
- `npm run build`: passes, no chunk-size warning.
- `tests/e2e/route-splitting.e2e.mjs` (port 8198): 22/22 pass at 390px and 1440px. Home fetches no other page's code;
  the shop's code is fetched on in-app navigation and renders products; a direct link to `/contact` and an unknown
  URL (404) both work.
- Existing e2e suites on the split build (port 8198): `asset-loading` 32/32, `checkout` 9/9,
  `unpublished-visibility` 18/18, `search-and-filters` 101 pass + 8 known (documented app/data defects), 0 failed.
- Production smoke test (built with placeholder `VITE_` values, `vite preview` on port 8199, fake Supabase):
  10/10 pass at 390px and 1440px. Home downloads only `index` + `vendor-*`; `/shop` downloads its chunks on
  navigation and renders products; `/admin` works by direct link; no page errors.

### Still open (owner decision)
- Long-lived cache headers for `/assets/*` in `vercel.json`. Production configuration, so not done here.
- Preloading the hero image, and re-encoding the 30 MB About video (unchanged from section 5).
