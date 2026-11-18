# P01-A1-T01: Frontend and UI baseline audit

Date: 2026-11-18 | Author: Agent1 | Branch: `agent1/P01-A1-T01-ui-audit` | Base: `616f52d` (read-only audit; no source changed)

Labels: **Verified** = I ran it or inspected the code line. **Suspected** = inferred, not proven.

## 0. Method and environment notes

- `npm ci` then `npx eslint src/components src/pages src/hooks`, `npm run build`, and a Puppeteer sweep that reuses `ensureServer`, `launch`, `openPage` and `FIXTURE` from `tests/e2e/lib/harness.mjs` on **port 8081**. Writes are refused by the harness (`writes = 0` on every run) and no request reached a real Supabase project.
- **Important finding about the harness (P1-5):** with no `.env`, `createClient('', '')` in `src/lib/supabase.ts:6` throws `supabaseUrl is required.` at module load. My first sweep (empty VITE_* as instructed) rendered a blank page on **all 104 route/width combinations**. I re-ran with **placeholder, non-secret** values passed only as process environment variables (`VITE_SUPABASE_URL=https://placeholder-test.supabase.co`, `VITE_SUPABASE_ANON_KEY=placeholder-anon-key`; the harness intercepts `*.supabase.co`). No `.env` file was created. The results in section 3 are from the second run. Existing e2e tests therefore only work on a machine that has a `.env`.
- Throwaway scripts are in `scratch/` (untracked, not committed). Screenshots: `scratch/shots/<route>-<width>.png`.

## 1. Route table (matches `src/App.tsx` order)

"Data" lists what the page itself loads. `static (empty)` means it imports `src/data/*` but the exported array is `[]` (see section 2).

| # | Path | Page file | Data source | Auth |
|---|---|---|---|---|
| 1 | `/` | `pages/Index.tsx` | `db_products` (via `home/FeaturedGear.tsx:29`), `sales`/`community_events` via child sections; otherwise static copy/assets | public |
| 2 | `/shop` | `pages/Shop.tsx` | `db_products` (Shop.tsx:132) + static `bikes`/`products` (empty) | public |
| 3 | `/shop/:category` | `pages/Shop.tsx` | same as `/shop` | public |
| 4 | `/sales` | `pages/SalesPage.tsx` | `db_products` (:53), `sales` (:58) + static `bikes`/`products`/`saleCategories` | public |
| 5 | `/components` | `pages/CategoryListingPage.tsx` (type=component) | `db_products` (:393) + static `products` (empty) | public |
| 6 | `/apparels` | `pages/CategoryListingPage.tsx` (type=apparel) | same | public |
| 7 | `/accessories` | `pages/CategoryListingPage.tsx` (type=accessory) | same | public |
| 8 | `/services` | `pages/Services.tsx` | none (renders `components/services/*` forms; submit writes `service_requests`/`profiles` in child components) | public |
| 9 | `/servicing` | `pages/BikeServicing.tsx` | static `data/services.ts` | public |
| 10 | `/servicing/schedule` | `pages/ScheduleAppointment.tsx` | static `data/services.ts`; writes `service_requests` (:137) | public (no gate) |
| 11 | `/servicing/schedule/:packageId` | `pages/ScheduleAppointment.tsx` | same | public |
| 12 | `/rental` | `pages/Rental.tsx` | static `data/rentalBikes.ts` (via `components/RentalBikes.tsx:16`) | public |
| 13 | `/community` | `pages/Community.tsx` | `community_events` via `hooks/useCommunityEvents.ts:66` | public |
| 14 | `/about` | `pages/About.tsx` | none (static copy, assets) | public |
| 15 | `/contact` | `pages/Contact.tsx` | writes `enquiries` (Contact.tsx:35) + EmailJS | public |
| 16 | `/pre-owned` | `pages/Shop.tsx` | same as `/shop` | public |
| 17 | `/admin` | `pages/AdminLogin.tsx` | none; compares against `VITE_ADMIN_EMAIL/PASSWORD` compiled into the bundle (AdminLogin.tsx:7-8), sets `sessionStorage` flag (:34) | public login form |
| 18 | `/admin/dashboard` | `pages/AdminDashboard.tsx` | `db_products`, `sales`, `orders`, `product_queries`, `service_requests` (:74-78) + `components/admin/*` | client-side gate only: `sessionStorage` flag (AdminDashboard.tsx:63) |
| 19 | `/auth` | `pages/Auth.tsx` | Supabase Auth (`signUp`/`signInWithPassword`, :29/:36) | public |
| 20 | `/dashboard` | `pages/UserDashboard.tsx` | `enquiries`, `orders`, `service_requests` (:75-85) | Supabase session; redirects to `/auth` if no user (:64-65). Verified: `/dashboard` lands on `/auth` for a guest |
| 21 | `*` | `pages/NotFound.tsx` | none | public (note: declared before the `/product/*` and `/brand`, `/db-product` routes; harmless in RR6 because ranking, but misleading) |
| 22 | `/product/:id` | `pages/ProductPage.tsx` | `db_products` (:53, `.eq("is_active", true)`) + static `bikes` (empty) | public |
| 23 | `/product/component/:id` | `pages/ApparelAccessoryPage.tsx` | static `products` only (empty) | public |
| 24 | `/product/apparel/:id` | `pages/ApparelAccessoryPage.tsx` | same | public |
| 25 | `/product/accessory/:id` | `pages/ApparelAccessoryPage.tsx` | same | public |
| 26 | `/brand/:brandSlug` | `pages/BrandGallery.tsx` | `db_products` (:59) | public |
| 27 | `/db-product/:id` | `pages/DBProductPage.tsx` | `db_products` (:93,:107) + static `bikes` fallback (empty) | public |

Always mounted outside `<Routes>`: `CartDrawer`, `CustomCursor` (returns `null`), `Toaster`, `Sonner`, `AuthProvider`, `CartProvider`. `pages/Brands.tsx` is not routed.

## 2. Components and pages still reading the static catalogue

**Key fact (Verified):** `src/data/bikes.ts:718` exports `bikes: Bike[] = []` ("Hardcoded bikes removed") and `src/data/products.ts:25` exports `products: Product[] = []`. So these static reads no longer show products; they are dead weight, and they cause **functional bugs** where a page depends only on them.

| File:line | What it reads | Effect today |
|---|---|---|
| `pages/ApparelAccessoryPage.tsx:6,33,104,130` | `products.find` | `/product/{component,apparel,accessory}/:id` **always** redirects to `/shop` (Verified: all three routes landed on `/shop`) |
| `pages/CategoryListingPage.tsx:6,403,407,477` | `products.filter` for categories/brands | filter facets derived from an empty array (Suspected: facets may be empty; DB rows come from :393) |
| `pages/Shop.tsx:8-11,141-142,263` | `bikes`, `products`, `bikeCategories` | brand list and the scoring pool include empty arrays; `isBike` fallback at :266 treats untyped items as bikes |
| `pages/SalesPage.tsx:9-11,136-146` | `bikes`, `products`, `saleSubcategories` | "fallback to curated static bikes" at :146 is a no-op |
| `pages/ProductPage.tsx:7,41,263,368` | `bikes`, `bikeCategories` | static lookup returns undefined, falls to DB (:53) |
| `pages/DBProductPage.tsx:5,56` | `bikes.find` | dead branch; page effectively DB only |
| `components/Header.tsx:10-14,60-75` | `bikes.filter` for mega-menu per category; static `accessories`/`components`/`brands`/`saleCategories` | mega-menu bike lists are empty (Suspected; menu categories are static constants) |
| `components/CheckoutModal.tsx:10-11,22-23` | `bikes.find`/`products.find` for item price | falls through to `??` default; price still comes from cart item (see security note) |
| `components/BikeCard.tsx:1`, `components/ProductCard.tsx:1` | type imports only | OK as types |
| `components/home/HotDealsGrid.tsx:3,12`, `NewArrivalsGrid.tsx:3,11`, `SummerSaleBanner.tsx:2,7` | `bikes` | all three are unused components (section 5) |
| `components/RentalBikes.tsx:16,79` | `rentalOptions` | legitimate static (rentals are not in `db_products`); Pending Verification whether rentals should move to DB |
| `pages/BikeServicing.tsx:11`, `pages/ScheduleAppointment.tsx:11` | `servicePackages` | legitimate static content (Agent3 area) |

Pages that already read `db_products` only: `BrandGallery.tsx:59`, `home/FeaturedGear.tsx:29`.

## 3. Responsive check (Puppeteer, fake-Supabase harness, port 8081)

26 paths x 4 widths (320, 390, 768, 1440) = **104 loads, 0 navigation errors, 0 refused writes**. "Overflow" = `max(documentElement.scrollWidth, body.scrollWidth) > clientWidth`. Console errors exclude failed-resource noise (harness behaviour).

Paths checked: `/`, `/shop`, `/shop/road`, `/sales`, `/components`, `/apparels`, `/accessories`, `/services`, `/servicing`, `/servicing/schedule`, `/servicing/schedule/basic`, `/rental`, `/community`, `/about`, `/contact`, `/pre-owned`, `/auth`, `/admin`, `/product/1`, `/product/component/1`, `/product/apparel/1`, `/product/accessory/1`, `/brand/scott`, `/db-product/<fixture bike id>`, `/no-such-page`, `/dashboard`. `/admin/dashboard` is not public (client-side gate) and was not swept.

Result summary:

| Route | 320 | 390 | 768 | 1440 |
|---|---|---|---|---|
| `/db-product/:id` | **overflow 325 > 320** (5 px) | ok | ok | ok |
| `/no-such-page` | ok, console error | ok, console error | ok, console error | ok, console error |
| all other 24 paths | ok | ok | ok | ok |

- **Overflow (Verified):** only `/db-product/:id` at 320 px. Cause: `.product-media` (`src/index.css:356-358`) is a grid `72px 1fr` with an 18 px gap and the page container; the grid, `.product-thumbnails`, `.product-image-stage` and `.product-info` all end at x = 325. The mobile override at `index.css:850` removes `position: sticky` but keeps the two-column grid. The marquee strip `DIV.whitespace-nowrap flex gap-10` is clipped by an `overflow-hidden` ancestor and is not the cause.
- **Console errors:** the only one is `404 Error: User attempted to access non-existent route` from `NotFound.tsx` (intentional `console.error`, all widths). Zero page errors in the second run.
- **Redirects (Verified):** `/product/1`, `/product/{component,apparel,accessory}/1` -> `/shop`; `/dashboard` -> `/auth`.
- **Content note:** `/brand/scott` rendered only the heading plus empty state (page text length 1112 chars) because the fixture has no matching Scott rows; not a defect by itself.
- Screenshots (104 files): `scratch/shots/{home,shop,shop_road,sales,components,apparels,accessories,services,servicing,servicing_schedule,servicing_schedule_basic,rental,community,about,contact,pre-owned,auth,admin,product_1,product_component_1,product_apparel_1,product_accessory_1,brand_scott,db-product_<id>,no-such-page,dashboard}-{320,390,768,1440}.png`. Folder: `C:/Users/HP/Desktop/pro-bikers-wt/agent1/scratch/shots/` (untracked, not committed). Machine-readable results: `scratch/resp.json`.
- Limitations: viewport screenshots only (not full page); 4.5 s settle time; the intro animation (`BikeIntro`) was not interacted with; dialogs/drawers were not opened at each width.

## 4. Accessibility pass

### 4.1 Missing or empty `alt` (Verified by script plus inspection)
- Only two `<img>` without an `alt` attribute: `components/admin/ServicesManagement.tsx:86` (a `document.write` template in the admin print window) and a comment match at `components/intro/BikeIntro.tsx:225` (false positive).
- Empty `alt=""` (fine if decorative, check each): `community/EventDetail.tsx:129`, `community/JoinCta.tsx:33`, `community/RiderIdCard.tsx:123`, `home/JoinTheRide.tsx:52` (unused component), `intro/BikeIntro.tsx:398` (already `aria-hidden`), `admin/ProductsManagement.tsx:1123`. EventDetail:129 and RiderIdCard:123 are content images (Suspected: should have text).
- `<video>`: `pages/About.tsx:460` has `controls` but no captions/`<track>` (Verified); `home/HeroSection.tsx:36` autoplays a muted loop and is an unused component.

### 4.2 Unlabeled form controls
Public forms use **placeholder text as the only label** and have no `<label>`, `htmlFor`, `id` or `aria-label` (Verified by grep counts `label=0, htmlFor=0, aria-label=0`):
- `pages/Auth.tsx:79,87,107,115` (email/password, both tabs)
- `pages/Contact.tsx:105-109` (name, email, subject, message)
- `pages/AdminLogin.tsx:52,60`
- `components/Header.tsx:780` (search box; its submit button at ~:788 is icon-only with no `aria-label`)
- `pages/Shop.tsx:788` and `pages/SalesPage.tsx:346` (sort `<select>`: a sibling `<span>` is not programmatically associated), `SalesPage.tsx:301` (search input)
- `components/ProductQueryForm.tsx:77,88,100`, `components/ReviewSection.tsx:150,161,177`, `components/CheckoutModal.tsx:215,229,242,255`: these have `<label>` tags (3/4/5) but **no `htmlFor`/`id` pairing**, so labels are not associated unless they wrap the control (Suspected for wrapping; the `<label>` count equals the control count, so likely wrapped. Needs a runtime check).
- Admin and services forms (Agent3 areas) have the same pattern: `components/admin/*.tsx` (about 40 controls), `components/services/{BikeFittingForm,CustomBuildForm,EstimateApproval,PickupDeliveryForm,ReminderSettings,SuspensionTuningForm}.tsx` (placeholder-only `Input`/`Textarea`).
- Icon-only buttons: `Header.tsx` contains **no** `aria-*` or `role` attribute at all (Verified by grep); the search/cart/menu icon buttons rely on icons only.

### 4.3 Dialogs, drawers and focus traps
- `components/CartDrawer.tsx:76-77` uses the Radix `Sheet`: focus trap, Esc and `aria-modal` come from Radix (OK). Defect: `aria-describedby="cart-description"` points at the **title** element (`SheetTitle id="cart-description"`, :79), so there is no real description.
- `components/CheckoutModal.tsx:140` is a hand-rolled `fixed inset-0` overlay: no `role="dialog"`, no `aria-modal`, no `aria-labelledby`, no Esc handler, no focus trap or focus return, no scroll lock, backdrop does not close it (Verified by grep). Keyboard users can tab to the page behind. **P1.**
- Filter drawers `pages/Shop.tsx:975-990` and `pages/CategoryListingPage.tsx:927`: motion `div`s with `fixed` positioning, no `role="dialog"`, no Esc, no trap or focus return (Verified).
- Mobile menu `components/Header.tsx:863` (`fixed inset-0 z-[60]`): scroll lock is applied (`Header.tsx:196-197`), but no `role`, `aria-modal`, Esc, trap or `aria-expanded` on the toggle (Verified by grep; Suspected the toggle lacks `aria-expanded`).
- Header search overlay (`Header.tsx:~770-790`) uses `autoFocus` and no Esc handling visible in the markup (Suspected).
- Tab groups `community/ClubValues.tsx:74` and `community/RideFormats.tsx:87` implement `onKeyDown` arrow navigation (good).

### 4.4 `prefers-reduced-motion`
- Good: `src/index.css:116` (transitions only when `no-preference`), `index.css:278-290` (global reduce block sets `animation-duration`/`transition-duration` to 0.01 ms and `cursor: auto`), `lib/motion.ts:30-43` (`useReducedMotion`-style hook), GSAP hooks `home/brand-story/useBrandScrollStory.ts`, `home/store-story/useStoreScrollStory.ts`, `intro/BikeIntro.tsx`, `home/HomeHero.tsx`, `home/RideJourney.tsx`, `community/*` (Verified by grep for `matchMedia`/`reducedMotion`).
- **Gap (Verified):** the global CSS block cannot stop Framer Motion, which animates `transform`/`opacity` in JavaScript, and there is **no `MotionConfig reducedMotion="user"`** anywhere (`grep MotionConfig src` returns nothing). 43 files import `framer-motion`/`gsap` with no reduced-motion handling; the main ones are `ScrollReveal.tsx`, `Header.tsx`, `Footer.tsx`, `CartDrawer.tsx`, `CheckoutModal.tsx`, `DbProductCard.tsx`, `ProductCard.tsx`, `BikeCard.tsx`, `ReviewSection.tsx`, `WhatsAppButton.tsx`, `AnnouncementBar.tsx` (marquee), `pages/{Index,Shop,SalesPage,CategoryListingPage,ProductPage,DBProductPage,BrandGallery,About,Contact,Services}.tsx`, and `home/{BrandsSection,ShopByCategory,ContactCardsSection}.tsx`. Single fix: wrap the app in `<MotionConfig reducedMotion="user">` in `App.tsx` (shared file, needs ORCH grant).
- `About.tsx:460` video has `controls` but `preload="metadata"` (OK); `home/HeroSection.tsx:36-41` autoplays (unused component).
- Page background marquee (`whitespace-nowrap flex gap-10`) on product pages is CSS/JS driven and is not paused for reduced motion (Suspected).

## 5. Lint, bundle and dead code

### 5.1 ESLint (`npx eslint src/components src/pages src/hooks`)
Total **40 errors, 4 warnings**. Split:

| Group | Errors | Warnings | Detail |
|---|---|---|---|
| UI-owned (Agent1) | **26** | 3 | `DbProductCard.tsx` 1 (:47); `motion/ArrowCta.tsx` 2 (:67,:83); `CategoryListingPage.tsx` 1 (:580) +1 warning; `DBProductPage.tsx` 3 (:170,:210 `no-empty`,:265); `ProductPage.tsx` 9 (:69,:88,:99,:123,:133,:285,:300,:323,:338; 4 are `no-empty`); `SalesPage.tsx` 6 (:88,:152,:157,:167,:178,:179); `Shop.tsx` 4 (:193,:266 x2,:281) +1 warning; `ReviewSection.tsx` 1 warning |
| Agent3 areas (admin/services/Admin*/UserDashboard/BikeServicing/ScheduleAppointment) | **14** | 1 | `admin/EventsManagement.tsx` 6, `admin/OrdersManagement.tsx` 1, `admin/ProductsManagement.tsx` 2, `admin/ServicesManagement.tsx` 3, `ScheduleAppointment.tsx` 2; `services/ServiceRequestForm.tsx` 1 warning |

All errors are `@typescript-eslint/no-explicit-any` or `no-empty` (empty `catch {}` blocks). Note: the rest of the repository-wide 44 errors (CLAUDE.md baseline) live outside the scanned folders (`src/lib`, `src/contexts`, `tailwind.config.ts`, etc.).

### 5.2 Bundle (`npm run build`, passes in about 16 s)
- **One** JS chunk exceeds 500 kB: `dist/assets/index-CTIj_tfI.js` = **1,443.97 kB** (419.95 kB gzip). CSS `index-BHOXLTZi.css` = 174.66 kB (28.69 kB gzip).
- Cause (Verified: `App.tsx` imports all 22 pages statically; no `React.lazy`/`Suspense` anywhere): everything ships in a single entry chunk, including the admin dashboard and all `components/admin/*`, the services forms, GSAP and Framer Motion, `@supabase/supabase-js`, EmailJS, Radix/shadcn, and the large static data files (`bikes.ts` 732 lines, `components.ts`, `accessories.ts`, `brands.ts`).
- Heavy media in `dist/assets` (not JS chunks, but they dominate page weight): `sudhir_video-*.mp4` **30.1 MB** (imported at `pages/About.tsx:14`), `cool-bicycle-outdoors.jpg-*.jpeg` 5.9 MB (`community/JoinCta.tsx:5`, `community/RideFormats.tsx:11`), 14 images between 0.8 and 1.1 MB (e.g. `rental-bikes.jpg`, `bike-servicing-hero.png`, `probikers_storefront.jpg`), `shop-gear.jpg` 710 kB. `src/assets` also holds an unreferenced-looking 7.4 MB `hero img pedeling.mp4` and 2.8 MB `Mountain_bike.png` (Suspected unused; not in dist listing for the former).

### 5.3 Dead or unused components (Verified by import search over `src`; dynamic imports none)
Never imported anywhere:
- Pages: `pages/Brands.tsx` (not routed).
- Home: `home/{CategorySection,CommunitySection,CTASection,DynamicSaleBanner,GCNSection,HeroSection,HotDealsGrid,JoinTheRide,LegacySection,NewArrivalsGrid,PromoBanners,ServicesSection,StickyCTA,SummerSaleBanner,TestimonialsSection,TrustBar}.tsx` (16 files; the live homepage uses `HomeHero`, `RideJourney`, `FeaturedGear`, `ShopByCategory`, `FeaturedBrands`, `UpcomingRides`, `StoreShowcaseSection`, `WhyChoose`, `CustomerTestimonials`, `ContactCardsSection`).
- Other: `community/StoryTimeline.tsx`, `components/NavLink.tsx`, `hooks/useCardParallax.ts`.
- shadcn primitives with no importer: `accordion, alert, aspect-ratio, avatar, breadcrumb, calendar, chart, collapsible, command, context-menu, drawer, form, hover-card, input-otp, menubar, navigation-menu, pagination, popover, progress, radio-group, resizable, scroll-area, sidebar, switch, table, toggle-group` (tree-shaken from the bundle; they only add source noise and unused deps such as `recharts`, `vaul`, `cmdk`, `input-otp`, `react-resizable-panels`; dependency cleanup needs ORCH approval).
- Dead static data: the empty `bikes`/`products` arrays and the `scraped-bikes.json`, `bikes.json`, `accessory-images-to-update.json` files in `src/data/` (Suspected unreferenced; JSON was not traced).
- `CustomCursor` is mounted in `App.tsx` but returns `null`.

## 6. Findings, ranked

### P0
None found in the UI layer that is not already a known P0 in CLAUDE.md. For completeness (Verified in code, already tracked, Agent2/Agent3 area): admin auth is client-side (`AdminLogin.tsx:7-8,34`; `AdminDashboard.tsx:63`) and `CheckoutModal.tsx:22-23,99-124` computes price/stock in the browser.

### P1
1. **P1-1 (Verified)** `/product/{component,apparel,accessory}/:id` always redirect to `/shop` (`ApparelAccessoryPage.tsx:33,130`) because static `products` is empty. Any inbound or internal links to these URLs are broken. Also `DbProductCard`/cards may link there (Suspected; check link targets).
2. **P1-2 (Verified)** Hand-rolled modal and drawers have no focus trap, Esc, `role="dialog"` or focus return: `CheckoutModal.tsx:140`, `Shop.tsx:975-990`, `CategoryListingPage.tsx:927`, `Header.tsx:863`.
3. **P1-3 (Verified)** Public forms (login, signup, contact, header search, sort selects) have no accessible names beyond placeholders: `Auth.tsx:79-115`, `Contact.tsx:105-109`, `AdminLogin.tsx:52-60`, `Header.tsx:780`, `Shop.tsx:788`, `SalesPage.tsx:301,346`. `Header.tsx` has zero ARIA attributes.
4. **P1-4 (Verified)** No `MotionConfig reducedMotion="user"`; Framer Motion animations ignore the OS setting across 40+ files (section 4.4).
5. **P1-5 (Verified)** App cannot start without VITE_SUPABASE_* values (`supabase.ts:6` throws on empty URL), so the whole site is blank in any environment lacking them, and the e2e harness cannot run on a clean checkout. Needs a guard or documented test env (Agent2 owns `supabase.ts`).
6. **P1-6 (Verified)** Single 1.44 MB JS chunk, no route-level code splitting; admin and service code ship to every shopper. 30 MB About video and a 5.9 MB JPEG are bundled as hashed assets.
7. **P1-7 (Verified)** Static catalogue reads are dead (empty arrays) yet still drive Shop/Sales/Category brand and facet logic and `Header.tsx` mega-menu (section 2); catalogue facets may be incomplete or empty. (Suspected for the user-visible impact; confirm with Header screenshot at 1440 px.)

### P2
1. **P2-1 (Verified)** 5 px horizontal overflow on `/db-product/:id` at 320 px (`index.css:356-358,850`).
2. **P2-2 (Verified)** 26 UI-owned lint errors and 3 warnings (section 5.1), mostly `any` and empty `catch`. The task rule is "no new errors"; these are baseline.
3. **P2-3 (Verified)** The 20 unused components/hook/page and 26 unused shadcn primitives (section 5.3), plus 3 stale JSON files.
4. **P2-4 (Verified)** `CartDrawer.tsx:77-79`: `aria-describedby` references the title.
5. **P2-5 (Verified)** `About.tsx:460` video lacks captions; `EventDetail.tsx:129` and `RiderIdCard.tsx:123` use `alt=""` on likely content images (Suspected).
6. **P2-6 (Verified)** `/no-such-page` logs a `console.error` on every 404 (`NotFound.tsx`); the catch-all `*` route is declared mid-list in `App.tsx` (harmless).
7. **P2-7 (Suspected)** The `/servicing/schedule*` booking flow and `/admin` are reachable without any gate (Agent3/Agent2 scope).
8. **P2-8 (Suspected)** `product-media` and other fixed-width CSS (`minmax(620px, …)` at `index.css:351`) rely on media-query overrides; other rarely used routes (`/admin/dashboard`, post-submit states, open dialogs) were not swept at 320 px.

## 7. Proposed follow-up tasks (not started)

| ID | Task | Owner | Depends on |
|---|---|---|---|
| F1 | Remove or redirect `/product/{component,apparel,accessory}/:id`; point cards to `/db-product/:id` and delete `ApparelAccessoryPage` static path | Agent1 | `App.tsx` grant from ORCH |
| F2 | Accessible overlay layer: reuse Radix `Dialog`/`Sheet` for `CheckoutModal`, filter drawers and mobile menu (trap, Esc, focus return, labelling) | Agent1 (CheckoutModal logic: Agent3) | Agent3 sign-off on CheckoutModal |
| F3 | Add real `<label>`/`aria-label` to Auth, Contact, search, sort controls; add ARIA to Header icon buttons | Agent1 (Auth/AdminLogin: coordinate Agent2/3) | none |
| F4 | `MotionConfig reducedMotion="user"` in `App.tsx`; pause marquee/ticker on reduce | Agent1 | `App.tsx` grant |
| F5 | Route-level `React.lazy` + `manualChunks` (vendor split: react, framer-motion, gsap, supabase); move About video to external/compressed host, compress large images | Agent1 | `vite.config.ts` and `App.tsx` grants; media hosting decision |
| F6 | Drop the dead static catalogue reads and the empty `bikes`/`products` modules; derive Shop/Category facets from `db_products` | Agent1 | decision to keep `rentalBikes`/`services`/`saleCategories` static |
| F7 | Delete unused home/community components, `Brands.tsx`, `useCardParallax`, unused shadcn files; prune dependencies | Agent1 + ORCH (deps) | ORCH approval for `package.json` |
| F8 | Fix 26 UI lint errors (`any`, empty catch) | Agent1 | none |
| F9 | Fix 320 px overflow on `.product-media` | Agent1 | none |
| F10 | Make `supabase.ts` fail soft with a clear message or provide a test env file/documented placeholder vars for e2e | Agent2 / Agent4 | ORCH decision |
| F11 | Extend the responsive sweep to open dialogs, filter drawer, mobile menu and `/admin/dashboard` as e2e tests | Agent4 | F2 |

## 8. Commands run and results

| Command | Result |
|---|---|
| `npm ci` | success (puppeteer postinstall notice only; browser already available) |
| `npx eslint src/components src/pages src/hooks` | 40 errors, 4 warnings (26 / 3 UI, 14 / 1 Agent3) |
| `npm run build` | pass, 16 s; one chunk over 500 kB (1,443.97 kB) |
| Puppeteer sweep (`scratch/resp.mjs`, port 8081, harness helpers) | 104 loads, 0 errors, 1 overflow, 0 writes. First attempt with empty VITE_* rendered blank pages (see section 0) |
| Dev server on 8081 | started by the harness and stopped; port 8080 never touched |
