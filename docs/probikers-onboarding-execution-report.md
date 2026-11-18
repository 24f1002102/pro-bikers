# ProBikers: product onboarding, execution report

Written for: the ProBikers owner, to review the products created and decide what is needed before publication.
Scope: the 117 products classified NEW_WEBSITE_PRODUCT in `docs/probikers-master-onboarding-report.md`.
Per-product detail (IDs, prices, image and information source URLs, issues): `data/onboarding-research/onboarding-results.csv`.

## Outcome

| | Products |
|---|---|
| Created through the Admin Panel, **unpublished** | **95** |
| Failed during creation | 0 |
| Pending (not created) | 22 |
| Total in scope | 117 |

Nothing was published. Not processed, as instructed: the 21 stock updates, 7 possible duplicates, 2 variant mismatches, 10 incomplete products and the other existing website products.

### Quality of the 95 created products
- Identity verified online (exact part number/EAN/colour on an official or authorised page): 40; partly verified: 46; not found online (created from the stock-count data only): 9.
- With an image: 39 (only exact-variant matches whose URL loaded as an image were used); **without an image: 56**.
- Price = importer MRP: 85; price from a current Indian market listing (no importer MRP): 10. MRP is stored as "MRP (₹)" information, never as a sale price; no product is marked on sale.
- Each created row was read back after saving and compared field by field (name, brand, type, category, price, MRP, stock, size, colour, images, specifications, unpublished): 95 of 95 matched.

## Pending (22): no price available
The Admin Panel requires a price above ₹0. These products have no importer MRP in the master and research found no current Indian price (a foreign price is not converted into a suggested price).
| Master | Product | Qty | Research | Foreign price found |
| --- | --- | --- | --- | --- |
| PB-010 | Brompton Quad Lock Phone Mount with Universal Adaptor | 1 | partial | USD 76.99 at https://us.brompton.com/p/590/brompton-phone-mount-with-universal-adaptor; GBP 48.00 on brompton.com UK (search snippet) |
| PB-013 | Blackburn Click USB Rear Light | 8 | partial | USD 13.99 (was USD 21.95) at https://www.blackburndesign.com/p/click-usb-rear-bike-light/BB-7074412.html (per search snippet; page now offline) |
| PB-060 | Selle SMP Bar Tape Grip Gel 2.0 (White / 3.0mm) | 1 | partial | USD 38.90 at https://sellesmp.com/en/bar-tape-grip-gel-2-0.html |
| PB-073 | Syncros Capilano Urban Memory Foam Saddle (Black / M/L (190mm)) | 6 | verified | USD 39.99 at https://www.scott-sports.com/us/en/product/syncros-capilano-urban-memory-foam-saddle (per search listing) |
| PB-074 | Syncros Capilano Urban Gel Saddle (Black / S/M Gel) | 3 | verified | USD 44.99 at https://syncros.com/us/en/product/syncros-capilano-urban-gel-saddle (per search listing); EUR 41.00 at https://www.viladomat.com/en/saddles/126220-1304691-capilano-urban-gel.html |
| PB-075 | PRO Stealth Offroad Sport Saddle (Black/Grey / 142mm CrMo) | 2 | partial | AUD 141.83 (RRP AUD 179.65) at https://shop.tunecycles.com.au/pro-stealth-offroad-sport-saddle-142mm-black-crmo |
| PB-076 | PRO Sirin Women's Saddle (Black / Women's) | 1 | partial | — |
| PB-085 | Brooks Cambium C13 Saddle (Black / All Weather) | 1 | partial | GBP 149.99 at https://www.sjscycles.co.uk/saddles/brooks-c13-cambium-all-weather-saddle-145-mm-black (145 mm) |
| PB-097 | Scotia Elite Tyre (32C) (Black / 700x32C Folding) | 5 | not_found | — |
| PB-098 | Scotia Elite Tyre (35C) (Black / 700x35C Folding) | 1 | not_found | — |
| PB-099 | Vittoria Zaffiro Evo Tube Type Tyre (23c) (Black / 700x23c Folding) | 10 | verified | USD 48.99 list (USD 42.99 sale) at https://www.performancebike.com/vittoria-zaffiro-evo-v-g2.0-road-tire-black-700c-23mm-11a00938/p1828717 |
| PB-103 | Vittoria Zaffiro Evo Tube Type Tyre (23c Red) (Red / 700x23c Folding) | 1 | partial | — |
| PB-105 | Pirelli P7 Sport Tyre (Black / 700x26c Clincher) | 1 | verified | USD 58.90 at https://www.cahabacycles.com/products/pirelli-p7-sport-tire-700-x-26-clincher-folding-black (search excerpt) |
| PB-106 | Pirelli P ZERO Velo Tyre (Black / 700x28C Clincher) | 1 | not_found | — |
| PB-111 | Vittoria Zaffiro Pro Home Trainer Tyre (Full Red / 700x23c Trainer) | 1 | verified | USD 34.99 at https://www.outlandusa.com/p/vittoria-zaffiro-pro-home-trainer-fold-full-red-700x23c (variant shown as unavailable) |
| PB-112 | Syncros Tailor Cage 3.0 Left Hand Entry (6519222) | 3 | partial | EUR 4.99 (MSRP) at https://www.sportokay.com/hr_de/syncros-tailor-cage-3-0-flaschenhalter.html; USD 13.99 at https://www.scott-sports.com/us/en/product/syncros-tailor-3-0-bottle-cage (per search listing) |
| PB-114 | Syncros Tailor Cage 3.0 Left Hand Entry (0036222) | 2 | verified | EUR 4.99 (MSRP) at https://www.sportokay.com/hr_de/syncros-tailor-cage-3-0-flaschenhalter.html; USD 13.99 at https://www.scott-sports.com/us/en/product/syncros-tailor-3-0-bottle-cage (per search listing) |
| PB-118 | Syncros Tailor Cage 3.0 Left Hand Entry (0002222) | 1 | verified | EUR 4.99 (MSRP) at https://www.sportokay.com/hr_de/syncros-tailor-cage-3-0-flaschenhalter.html; USD 13.99 at https://www.scott-sports.com/us/en/product/syncros-tailor-3-0-bottle-cage (per search listing) |
| PB-119 | Rockbros Saddle Bag Cage | 5 | verified | EUR 13.50 at https://motivs.eu/en/bicycle-bottle-holders/rockbros-31210013001-multifunctional-saddle-bag-stabilizer-bottle-cage-mount-black; USD 24.99 at https://rockbrosbike.us/products/multifunction-saddle-rail-rear-rack (search snippet) |
| PB-155 | Superfeet Blue Everyday Comfort Insole | 2 | partial | — |
| PB-156 | Superfeet Pain Relief Everyday Insoles | 1 | partial | — |
| PB-157 | Superfeet Yellow Control Power & Performance Insole | 1 | not_found | — |

## Before publishing: what needs a human check
1. **Images (56 products have none).** Official images were often unavailable (sites blocked automated access or showed a different colour). Image usage rights were not assumed: the images used are hotlinked from the source pages listed in the CSV; confirm permission with the brand/distributor or replace them with your own photos.
2. **Identity checks found in research** (labels vs official data), for example: Reacto SP part no. 2129002103 vs official 2128002103; Kool-Stop barcode vs official UPC; Selle Italia Gravel saddle EAN listed as Grey (stock count: Black); Castelli "Brown" gloves (no official brown; nearest Clay / Deep Bordeaux); Giyo "GMC-04 L" pumps (model code not found, possibly GM-04L); Scotia tyres (brand not found online); Elite Tudor bottle barcode matches a Jayco bottle; Kenda K1160A tied to Valkyrie Pro, not Elite. Full list: CSV column "issues".
3. **Prices.** Suggested price = importer MRP where the master has one (never above MRP). 10 prices come from Indian retailer listings, several read from search results because the pages refused access; confirm them. Trek cage MRPs (₹1,209–1,399) are above Trek India's online price (₹929).
4. **Quantities** are as recorded in the master stock count (not independently verified).

## Application changes made (Phase 1)
- Admin Panel product form: **Published / Unpublished** switch (default Published, so existing behaviour is unchanged); **MRP (₹, reference only)** field stored with the specifications and never creating a sale badge; new categories Bar Tape, Fenders, Grips, Mounts (accessories) and Insoles, Headwear (apparel); "Unpublished" badge in the product list. Price remains editable.
- Customer pages: product detail (`/db-product/:id`, `/product/:id`) and "Similar products" now exclude unpublished products (listings, search, brand pages, home page and sale page already did).
- Tested before creating anything: `tests/e2e/unpublished-visibility.e2e.mjs`, 18/18 (a published probe product is visible on every customer surface; unpublished, it is hidden on all of them including its direct URL). Unit tests 43/43. After creation, opening a created product's direct URL on the real site redirected to /shop.
- Code backup before the change: `backups/code-before-publish-switch-2026-11-16/`. Nothing committed or deployed.

## Limits and risks to know
- "Hidden" means hidden **in the website**. The database's public access rule still lets anyone with the site's public API key read unpublished rows directly; fixing that needs a Supabase policy change (not made).
- The admin login email/password are read from `VITE_` variables, which Vite builds into the public JavaScript; anyone can extract them. Recommend moving admin login to Supabase Auth.
- Existing issue found while testing (not changed): `/product/:id` redirects every database bike to /shop; the shop itself links to `/db-product/:id`, so customers are not affected.

Regenerate this report: `node scripts/build-onboarding-results.mjs`.
