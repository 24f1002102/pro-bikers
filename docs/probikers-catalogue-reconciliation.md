# ProBikers — Catalogue Reconciliation (read-only)

| | |
|---|---|
| **Date** | 2026-11-16 |
| **Scope** | Dealer bicycle stock (two workbooks) compared with the 24 bike products on the website |
| **Nothing changed** | No import, no Supabase access or write, no product created, edited, deleted or published. The website, the backup and both workbooks are untouched (checksums verified, section 9). |
| **Companion file** | `data/probikers_catalogue_reconciliation.xlsx` — every record with its match, evidence and next action (8 sheets) |
| **Reproduce** | `node scripts/reconcile-catalogue.mjs --write` (pure Node, read-only on the inputs) |

## 1. Summary

- **Source rows:** 341 content rows across 11 worksheets in two workbooks → **328 bike records** (+ 13 non-record rows: section labels, repeated header rows, stray values).
- **Unique product candidates** (brand + model + colour): **210**, of which 150 have at least one row not marked sold, and 140 of those are not linked to any website product.
- **Confirmed matches: 0.** Nothing qualified: the website has no product codes, and no dealer row agreed with a website product on brand, model, size *and* colour at once. This is a finding, not a gap in the method.
- **Probable matches needing review: 19** records, linked to 9 website products (0 High, 3 Medium, 16 Low confidence).
- **Potential new website products: 138** records (122 have no price; 16 have one).
- **Possible duplicates: 51** records in 44 groups; 36 groups span both workbooks and 8 of those disagree on availability.
- **Missing price:** 298 of 328 records. **Unclear or conflicting availability:** 54 records. **No model (cannot be listed):** 13. **Sold:** 80 records.
- **Website bikes needing owner review: 15** of 24 (13 real products absent from the dealer lists, 2 test products).
- **Nothing is ready to import.** Every candidate lacks at least a price, model year, manufacturer code and an authorised image; the answers in section 8 come first.

## 2. Sources inspected

| Workbook | Worksheet (exact name) | Price column | Content rows | Bike records | Non-record rows |
| --- | --- | --- | --- | --- | --- |
| data/Bikes Stock List.xlsx | "Used Bike" | (none) | 25 | 22 | 3 |
| data/Bikes Stock List.xlsx | "Road Bike" | MRP Price | 66 | 65 | 1 |
| data/Bikes Stock List.xlsx | "Hybrid Bike " | Price | 35 | 35 | 0 |
| data/Bikes Stock List.xlsx | "MTB Bike" | Price | 5 | 4 | 1 |
| data/Bikes Stock List.xlsx | "Kids" | MRP Price | 3 | 2 | 1 |
| Probikers Bikes Stock List.xlsx | "Pre-owned Bikes " | (none) | 48 | 45 | 3 |
| Probikers Bikes Stock List.xlsx | "Clearance" | Price | 13 | 11 | 2 |
| Probikers Bikes Stock List.xlsx | "Road bikes in stock " | MRP Price | 74 | 74 | 0 |
| Probikers Bikes Stock List.xlsx | "Hybrid bikes in stock " | Price | 51 | 50 | 1 |
| Probikers Bikes Stock List.xlsx | "Mountain Bikes in stock " | Price | 15 | 14 | 1 |
| Probikers Bikes Stock List.xlsx | "KIDS Bike list " | Price | 6 | 6 | 0 |

Column layouts (row 1 of each sheet) are consistent apart from the first column, whose header is `Item ID`, `SKU`, `\`, `t` or `Column 1`, and which is blank for almost every row. Worksheet names keep their trailing spaces.

- The two files are different documents (different sheets, different dates), not copies: `data/Bikes Stock List.xlsx` was placed on disk on 2026-10-23 and is not in Git; `Probikers Bikes Stock List.xlsx` was committed on 2026-05-30. Which is newer in business terms is unconfirmed. Fingerprints are in section 9.
- Website products: 186 in the backup; 24 are bikes (2 are test products). The other 162 (accessories, apparel, components) are outside this comparison because the workbooks contain only bicycles.

## 3. Method and definitions

Each dealer record was compared with each website bike on: brand, exact model (typos and embedded size/colour codes normalised), generation/year, size and colour. No manufacturer code exists on the website and almost none in the workbooks, so codes could not decide a match. The full rules are in the workbook's *Method* sheet.

| Classification | Meaning |
| --- | --- |
| Confirmed existing product match | Brand, model, size and colour all agree with one website product; no generation/year conflict. |
| Probable match requiring review | Brand and model agree and colour agrees (or size agrees where colour cannot be compared), but something is unconfirmed. A known colour difference is never a match, because the site lists each colour as its own product. |
| Potential new website product | Not on the website by this analysis and stated as in stock/available. Still needs the missing information below. |
| Possible duplicate | Same brand, model, size, colour and groupset as an earlier row. May be a repeat entry or a second unit; not counted as a separate product until confirmed. |
| Availability or status unclear | Status is IN BOX, Advance booked, Sparingly used, Yet to service, blank, or contradicts sale-record columns. |
| Missing information prevents publication | No model (or brand): cannot be matched or listed. |
| Sold - not available (no listing action) *(added)* | Sold / Sold out with no website link. Added to the requested set because sold stock is not a publishing candidate. |
| Existing website product not matched to the supplied stock | Applies to website bikes (section 5): no dealer row is linked to them. |

A record gets exactly one classification, by this order: non-record rows are excluded → no model/brand → repeats an earlier row → linked to a website product → sold → unclear status → potential new product. Missing price, colour, year, code and images are shown as separate columns, so a record can be both, for example, a potential new product *and* missing its price. The match columns are filled for duplicates too.

**Assumptions to confirm:** one row = one physical bike (there is no quantity column); the `data/` workbook is read first when ordering duplicates; the dealer's plain colour words correspond to the base colour of the website's manufacturer colour names.

## 4. Results

| Classification | Records | `data/` workbook | root workbook |
| --- | --- | --- | --- |
| Confirmed existing product match | 0 | 0 | 0 |
| Probable match requiring review | 19 | 8 | 11 |
| Potential new website product | 138 | 75 | 63 |
| Possible duplicate | 51 | 3 | 48 |
| Availability or status unclear | 41 | 28 | 13 |
| Missing information prevents publication | 13 | 5 | 8 |
| Sold - not available (no listing action) | 66 | 9 | 57 |
| **Total** | 328 | 128 | 200 |

### 4.1 Probable matches requiring review

None is certain. In every case something differs or cannot be compared (usually size, since the site often records a frame size in cm). The list is complete; the full evidence for every record is in the workbook.

| Dealer row | Dealer bike | Status | Website product | Conf. | What is not confirmed |
| --- | --- | --- | --- | --- | --- |
| data/Road Bike #2 | MERIDA Scultura 4000 · XS · Red | In stock | Merida Scultura 4000 (Heritage Red/Grey) (411740a8…) | Low | size differs: dealer XS vs site "L"; colour partly overlaps: "Red" vs "Heritage Red/Grey" |
| data/Road Bike #5 | MERIDA Reacto 4000 · XS · Gold Black | In stock | Merida Reacto 4000 (Mineral Gold) (349201cb…) | Low | size differs: dealer XS vs site "3XS"; colour partly overlaps: "Gold Black" vs "Mineral Gold" |
| data/Road Bike #7 | MERIDA REACTO 4000 · S · Gold Black | In stock | Merida Reacto 4000 (Mineral Gold) (349201cb…) | Low | size differs: dealer S vs site "3XS"; colour partly overlaps: "Gold Black" vs "Mineral Gold" |
| data/Road Bike #21 | TREK DOMANE AL 2 54 RD-BK · M · Red | In stock | Trek Domane AL 2 Gen 4 (Fury Red) (e0ef9f0b…) | Medium | site name says Gen 4; dealer row gives no generation; size not comparable: dealer "M" vs site "49" |
| data/Road Bike #22 | TREK DOMANE AL 2 58 RD-BK · XL · Red | In stock | Trek Domane AL 2 Gen 4 (Fury Red) (e0ef9f0b…) | Medium | site name says Gen 4; dealer row gives no generation; size not comparable: dealer "XL" vs site "49" |
| data/Road Bike #38 | CANNONDALE Optimo · S · Blue | In stock | Cannondale CAAD Optimo 4 (Electric Blue) (ec2f4568…) | Low | model "Optimo" is only part of / near "CAAD Optimo 4" (partial); size not comparable: dealer "S" vs site "51cm" |
| data/Road Bike #39 | CANNONDALE Optimo · M · Blue | In stock | Cannondale CAAD Optimo 4 (Electric Blue) (ec2f4568…) | Low | model "Optimo" is only part of / near "CAAD Optimo 4" (partial); size not comparable: dealer "M" vs site "51cm" |
| data/MTB Bike #4 | TREK Marlin 4 · M/L · Purple Black | In stock | Trek Marlin 4 Gen 3 (Purple Flip/Black Fade) (193bb15b…) | Low | site name says Gen 3; dealer row gives no generation; size differs: dealer M/L vs site "XS" |
| root/Pre-owned Bikes #29 | Trek Domane AL 2 · 54.0 · Red | Sold | Trek Domane AL 2 Gen 4 (Fury Red) (e0ef9f0b…) | Low | site name says Gen 4; dealer row gives no generation; size differs: dealer 54.0 vs site "49" |
| root/Pre-owned Bikes #42 | Trek Domane AL5 · XL · Green | Available | Trek Domane AL 5 Gen 4 (Litchen Green) (ecfcb98d…) | Medium | site name says Gen 4; dealer row gives no generation; size not comparable: dealer "XL" vs site "44" |
| root/Road bikes in stock #11 | TREK Emonda ALR 5 · S · Grey/Black | In stock | Trek Emonda ALR 5 (Prismatic/Black Prismatic Fade) (8fdb460d…) | Low | size not comparable: dealer "S" vs site "56cm"; colour partly overlaps: "Grey/Black" vs "Prismatic/Black Prismatic Fade" |
| root/Road bikes in stock #27 | CANNONDALE Super6 Evo · XS · Black | In stock | Cannondale SuperSix EVO 3 (Black) (476f5f63…) | Low | model "Super6 Evo" is only part of / near "SuperSix EVO 3" (partial); size not comparable: dealer "XS" vs site "48cm" |
| root/Mountain Bikes in stock #5 | TREK Marlin 4 · M · Purple | In stock | Trek Marlin 4 Gen 3 (Purple Flip/Black Fade) (193bb15b…) | Low | site name says Gen 3; dealer row gives no generation; size differs: dealer M vs site "XS"; colour partly overlaps: "Purple" vs "Purple Flip/Black Fade" |
| root/Mountain Bikes in stock #7 | TREK Marlin 4 · XL · Purple/Black | In stock | Trek Marlin 4 Gen 3 (Purple Flip/Black Fade) (193bb15b…) | Low | site name says Gen 3; dealer row gives no generation; size differs: dealer XL vs site "XS" |
| root/Mountain Bikes in stock #11 | TREK Marlin 4 · M · Dark star | In Box | Trek Marlin 4 Gen 3 (6149a29b…) | Low | site name says Gen 3; dealer row gives no generation; colour not comparable: dealer "Dark star" vs site "Matte red" |
| root/Mountain Bikes in stock #12 | TREK Marlin 4 · M/L · Dark star | In Box | Trek Marlin 4 Gen 3 (6149a29b…) | Low | site name says Gen 3; dealer row gives no generation; colour not comparable: dealer "Dark star" vs site "Matte red" |
| root/Mountain Bikes in stock #14 | TREK Marlin 4 · M/L · Purple/Black | In Box | Trek Marlin 4 Gen 3 (Purple Flip/Black Fade) (193bb15b…) | Low | site name says Gen 3; dealer row gives no generation; size differs: dealer M/L vs site "XS" |
| root/Mountain Bikes in stock #20 | TREK Marlin 4 · L · Purple/Black | Sold | Trek Marlin 4 Gen 3 (Purple Flip/Black Fade) (193bb15b…) | Low | site name says Gen 3; dealer row gives no generation; size differs: dealer L vs site "XS" |
| root/Mountain Bikes in stock #21 | TREK Marlin 4 · L · Black | Sold | Trek Marlin 4 Gen 3 (Purple Flip/Black Fade) (193bb15b…) | Low | site name says Gen 3; dealer row gives no generation; size differs: dealer L vs site "XS"; colour partly overlaps: "Black" vs "Purple Flip/Black Fade" |

### 4.2 Same model, different variant (not matches)

36 dealer rows are the same model as a website product but a different colour, or a variant that cannot be corroborated. They are *not* linked, and (unless sold, duplicate or unclear) are classed as potential new products. Example: the dealer lists Trek FX3 in Grey/Maroon (S, L, XL) while the website has the FX 3 in Lunar Silver (M). The workbook's *Website bikes* sheet lists them per product.

### 4.3 Possible duplicates

44 groups (51 later rows). 36 span both workbooks, which suggests the two files overlap heavily rather than describing different stock. 8 groups disagree on availability, for example one workbook says In stock and the other says Sold. Full list: *Possible duplicates* sheet. The groups that disagree on status:

| Bike | Rows (status) |
| --- | --- |
| Scholl HB 7.1 · — · Black / Green | data/Used Bike #8 (Available); root/Hybrid bikes in stock #36 (IN BOX); root/Hybrid bikes in stock #51 (Sold) |
| LAPPIER Aircode DRS · M · Blue | data/Used Bike #18 (Sold); root/Road bikes in stock #24 (In stock) |
| TREK Emonda SL5 · M · White | data/Road Bike #19 (Advance booked); root/Road bikes in stock #64 (Sold) |
| SCOTT Addict 50 · M · Grey | data/Road Bike #26 (In stock); root/Road bikes in stock #78 (Sold) |
| POLYGON Strattos S2 · L · Blue | data/Road Bike #59 (IN BOX); root/Road bikes in stock #73 (Sold) |
| BERGAMONT Helix 1.5i · L · Silver | data/Hybrid Bike #4 (In stock); root/Hybrid bikes in stock #53 (Sold) |
| SCOTT Subcross J1 · M · Blue | data/Hybrid Bike #13 (In stock); root/Hybrid bikes in stock #18 (In stock); root/Hybrid bikes in stock #58 (Sold) |
| POLYGON Stratos S3 · S · Brown | root/Road bikes in stock #39 (In stock); root/Road bikes in stock #62 (Sold) |

### 4.4 Availability and status

| Reading | Records |
| --- | --- |
| In stock / available (dealer-stated) | 202 |
| Sold | 80 |
| IN BOX (meaning unconfirmed) | 42 |
| No status given | 1 |
| Yet to service (not ready?) | 1 |
| Advance booked (reserved?) | 1 |
| Sparingly used bike (condition, not availability) | 1 |

A dealer row is **not** proof that a bike can be sold online. Specifically: IN BOX (42), Advance booked (1), Sparingly used (1), Yet to service (1) and blank (1) are unclear; 8 rows say In stock/Available while a sale-record column is also filled (values not copied); 3 rows hold a number where the colour should be (possibly a quantity).

### 4.5 Missing information

| Missing | Records |
| --- | --- |
| Price | 298 |
| Model (cannot be listed) | 13 |
| Size | 12 |
| Colour | 15 |
| Model year | all 328 (never stated) |
| Manufacturer code / SKU | 318 (only 10 rows carry a code-like reference) |
| Images | all 328 (none supplied) |

Only 30 records carry a price (MRP/Price column), written in different styles (`224990.0`, `MRP 6,00,000`); it was read only where the cell is clearly an amount. The Clearance sheet also has a "Selling price" column, and one hybrid-sheet row has an unlabelled number; their meaning is unconfirmed and they are not used as prices.

### 4.6 Repeated dealer reference

Reference **KB30833** is on 2 rows for different bikes: data/Road Bike #31 = CANNONDALE Synapse Carbon 4, size M, Cream; root/Road bikes in stock #25 = CANNONDALE Synapse Carbon, size S, Crimson. A dealer reference cannot be used as a unique key until the dealer explains this. (The earlier prototype for KB30833 used the `data/` row: Synapse Carbon 4, M, Cream.)

## 5. Existing website bikes

| Website product | ID | Size | Price ₹ | Qty / status | Result | Dealer rows |
| --- | --- | --- | --- | --- | --- | --- |
| Trek FX 3 Gen 4 (Lunar Silver) | 167442dc-7c63-46e2-862d-8ff9f05e7c82 | M | 85299 | 1 / In Stock | Existing website product not matched to the supplied stock | none linked; 4 same-model row(s) in other variants |
| Trek Marlin 4 Gen 3 (Purple Flip/Black Fade) | 193bb15b-1d4f-4fe8-ba29-9fc817fb69bd | XS | 44399 | 0 / Out of Stock | Probably linked to dealer rows (not confirmed) | data/MTB Bike #4; root/Mountain Bikes in stock #5; root/Mountain Bikes in stock #6; root/Mountain Bikes in stock #7; root/Mountain Bikes in stock #14; root/Mountain Bikes in stock #20; root/Mountain Bikes in stock #21 |
| Marin Sky Trail 27.5 Red/Charcoal | 1f71a3aa-fc39-4468-9c6b-63cf7c49b5c9 | S | 33599 | 0 / Out of Stock | Existing website product not matched to the supplied stock | — |
| Merida Reacto 4000 (Mineral Gold) | 349201cb-a1a8-4822-a61a-722121a8d53f | 3XS | 269990 | 1 / In Stock | Probably linked to dealer rows (not confirmed) | data/Road Bike #5; data/Road Bike #7 |
| Merida Scultura 4000 (Heritage Red/Grey) | 411740a8-888d-47e9-bab4-c65c2738b58f | L | 219990 | 0 / Out of Stock | Probably linked to dealer rows (not confirmed) | data/Road Bike #2 |
| Trek Dual Sport 3 Gen 5 (Pennyflake) | 419c5a4b-ad83-43b2-875f-ac235599cca7 | XL | 74899 | 0 / Limited Stock | Existing website product not matched to the supplied stock | — |
| Argon 18 SUM | 4313cfca-2b36-4cf6-98b0-2aefa53a0db4 | M / XS / S | 220000 | 1 / In Stock | Existing website product not matched to the supplied stock | none linked; 6 same-model row(s) in other variants |
| Cannondale SuperSix EVO 3 (Black) | 476f5f63-6bd2-4d79-8624-8e8f86eba933 | 48cm | 399999 | 0 / Out of Stock | Probably linked to dealer rows (not confirmed) | root/Road bikes in stock #27 |
| __TEST_PROD__ | 4f79548e-d1e6-4243-933b-b46026c8ab6c | — | 9999 | 5 / In Stock | Test record (not a real product) | — |
| Marin Rift Zone 1 2023 (Orange/Blue) | 53067733-8a29-4ae8-bb07-a416852c6ff2 | M | 145999 | 1 / In Stock | Existing website product not matched to the supplied stock | — |
| Wilier GTR Team Ultegra Disc (Red/Grey) | 56c37897-eebc-40b3-b9b6-4cbf5c9b256f | M | 300000 | 0 / Out of Stock | Existing website product not matched to the supplied stock | — |
| Trek Marlin 4 Gen 3 | 6149a29b-0a91-4f61-a72e-25057750edf2 | M | 42000 | 4 / In Stock | Probably linked to dealer rows (not confirmed) | root/Mountain Bikes in stock #11; root/Mountain Bikes in stock #12; root/Mountain Bikes in stock #13 |
| Trek Emonda SL 5 (Solid Charcoal) | 86deecd3-0938-4069-8b5b-8d921b96d292 | 47cm | 238499 | 0 / Out of Stock | Existing website product not matched to the supplied stock | none linked; 4 same-model row(s) in other variants |
| Trek Emonda ALR 5 (Prismatic/Black Prismatic Fade) | 8fdb460d-f61f-4bab-96cb-31b65c212ee2 | 56cm | 176399 | 0 / Out of Stock | Probably linked to dealer rows (not confirmed) | root/Road bikes in stock #11 |
| Trek Madone SL 6 Gen 8 (Gloss Fury Red/Matte Deep Smoke) | 9fc7580e-ff01-4666-9146-0d4d7fb9879b | M/L | 435499 | 1 / In Stock | Existing website product not matched to the supplied stock | none linked; 1 same-model row(s) in other variants |
| Cannondale Synapse Carbon 5 (Phoenix Yellow) | a90d3670-426a-434f-aaee-cb7ec8f26de0 | 51cm | 268140 | 1 / In Stock | Existing website product not matched to the supplied stock | — |
| Veloce E2E Test Bike 2026 | af168d87-d01d-4584-9483-8c2ff0c951bd | — | 45000 | 0 / In Stock | Test record (not a real product) | — |
| Polygon Path 3 2026 - Green | b46e6122-3928-416d-8680-77f1ddbc287b | S | 55990 | 0 / Out of Stock | Existing website product not matched to the supplied stock | — |
| Trek Speed Concept SLR 7 (Emerald Iris/Trek Black) | c7a5c901-ae7e-4c69-9b13-82f303df6bf1 | L | 865799 | 0 / Out of Stock | Existing website product not matched to the supplied stock | none linked; 1 same-model row(s) in other variants |
| Trek Domane AL 2 Gen 4 (Fury Red) | e0ef9f0b-72b3-4e5c-9b1a-405a38d9efa5 | 49 | 98699 | 1 / In Stock | Probably linked to dealer rows (not confirmed) | data/Road Bike #21; data/Road Bike #22; root/Pre-owned Bikes #29 |
| Cannondale CAAD Optimo 4 (Electric Blue) | ec2f4568-feff-4c94-af4e-c31b28ec0587 | 51cm | 85599 | 0 / Out of Stock | Probably linked to dealer rows (not confirmed) | data/Road Bike #38; data/Road Bike #39 |
| Trek Domane AL 5 Gen 4 (Litchen Green) | ecfcb98d-c48c-4a7e-8b13-5da4bd877bf0 | 44 | 184299 | 1 / In Stock | Probably linked to dealer rows (not confirmed) | root/Pre-owned Bikes #42 |
| Trek Marlin 5 Gen 3 (Fury Red) | ee13e41b-c8c9-4ec2-8394-edeaf7ea1270 | L | 58199 | 0 / Out of Stock | Existing website product not matched to the supplied stock | none linked; 1 same-model row(s) in other variants |
| Avanti Giro F2 - Blue | f2d689f7-963d-4f53-b41d-ad79941ad9a8 | L | 36999 | 0 / Out of Stock | Existing website product not matched to the supplied stock | — |

**Needing owner review** (also in the workbook, with a suggested action each):

- **Trek FX 3 Gen 4 (Lunar Silver)** — Listed as in stock but absent from the dealer lists: owner to confirm current availability. The dealer lists the same model in other size/colour combinations (4 rows), none matching this listing.
- **Marin Sky Trail 27.5 Red/Charcoal** — Listed as out of stock and absent from the dealer lists: owner to confirm whether it is discontinued, a special order, or should stay listed.
- **Trek Dual Sport 3 Gen 5 (Pennyflake)** — Listed as out of stock and absent from the dealer lists: owner to confirm whether it is discontinued, a special order, or should stay listed.
- **Argon 18 SUM** — Listed as in stock but absent from the dealer lists: owner to confirm current availability. The dealer lists the same model in other size/colour combinations (6 rows), none matching this listing.
- **__TEST_PROD__** — Owner to review: appears to be a test product visible to customers; consider removal after owner approval.
- **Marin Rift Zone 1 2023 (Orange/Blue)** — Listed as in stock but absent from the dealer lists: owner to confirm current availability.
- **Wilier GTR Team Ultegra Disc (Red/Grey)** — Listed as out of stock and absent from the dealer lists: owner to confirm whether it is discontinued, a special order, or should stay listed.
- **Trek Emonda SL 5 (Solid Charcoal)** — Listed as out of stock and absent from the dealer lists: owner to confirm whether it is discontinued, a special order, or should stay listed. The dealer lists the same model in other size/colour combinations (4 rows), none matching this listing.
- **Trek Madone SL 6 Gen 8 (Gloss Fury Red/Matte Deep Smoke)** — Listed as in stock but absent from the dealer lists: owner to confirm current availability. The dealer lists the same model in other size/colour combinations (1 row), none matching this listing.
- **Cannondale Synapse Carbon 5 (Phoenix Yellow)** — Listed as in stock but absent from the dealer lists: owner to confirm current availability.
- **Veloce E2E Test Bike 2026** — Owner to review: appears to be a test product visible to customers; consider removal after owner approval.
- **Polygon Path 3 2026 - Green** — Listed as out of stock and absent from the dealer lists: owner to confirm whether it is discontinued, a special order, or should stay listed.
- **Trek Speed Concept SLR 7 (Emerald Iris/Trek Black)** — Listed as out of stock and absent from the dealer lists: owner to confirm whether it is discontinued, a special order, or should stay listed. The dealer lists the same model in other size/colour combinations (1 row), none matching this listing.
- **Trek Marlin 5 Gen 3 (Fury Red)** — Listed as out of stock and absent from the dealer lists: owner to confirm whether it is discontinued, a special order, or should stay listed. The dealer lists the same model in other size/colour combinations (1 row), none matching this listing.
- **Avanti Giro F2 - Blue** — Listed as out of stock and absent from the dealer lists: owner to confirm whether it is discontinued, a special order, or should stay listed.

The linked products above are linked only *probably*; none has been confirmed, so no stock, price or listing should change on this basis.

## 6. Potential new products

138 records (140 model/colour candidates when grouped) are not on the website by this analysis. They are listed with sizes, statuses and source rows in the workbook's *Product candidates* sheet. None can be published yet: 122 have no price, and all lack a model year, a manufacturer code and an authorised image. Brand spellings in the sheets (e.g. Lappier/Lapierre, Willier/Wilier, Gueercoddi/Guerciotti) were normalised only for matching; the raw spelling is kept in the workbook.

## 7. Business-data protection

The Used Bike, Pre-owned, Road Bike, Kids and Clearance sheets contain internal columns (purchase cost, sold-for, salesperson, incentive, paid, selling price, date sold). **None of their values appears in the workbook or this report**; the workbook only notes that a sale-record column is populated where that contradicts an 'available' status. The verification (section 9) checks every internal value against the whole output. Pre-owned and used bikes are flagged because their sheets are mostly internal sale records.

## 8. Questions that must be answered before any import

| # | Topic | Question | Evidence |
| --- | --- | --- | --- |
| 1 | Source of truth | Which workbook is the current stock list: `data/Bikes Stock List.xlsx` or `Probikers Bikes Stock List.xlsx`? Should the other be retired? | 36 duplicate groups appear in both files and 8 of them disagree on status (e.g. in stock in one, sold in the other). |
| 2 | Row meaning | Does each spreadsheet row represent exactly one physical bike? There is no quantity column. | Identical rows exist (51 rows share brand/model/size/colour/groupset with an earlier row). The colour column holds a bare number on 3 rows (quantity?). |
| 3 | Status words | What do these statuses mean for the shop: IN BOX, Advance booked, Sparingly Used bike, Yet to service, and a blank status? Which may be sold online? | IN BOX 42 rows, Advance booked 1, Sparingly used 1, Yet to service 1, blank 1. |
| 4 | Status conflicts | Rows marked In stock/Available also have sale-record columns filled. Are they sold? | 8 rows. Values were not copied. |
| 5 | Prices | Which price may the shop show? 298 of 328 rows have no price; 30 have one (MRP/Price column). Who supplies the rest? | Prices are never invented. The Clearance sheet also has a 'Selling price' column and some sheets have an unlabelled number: are those clearance offers, completed sales, or something else? |
| 6 | Clearance | Are rows flagged 'Clearance' to be sold online, and at what price? | 20 rows are on or flagged for the Clearance list. |
| 7 | Item IDs / SKUs | What is the authoritative item ID or SKU? Which column holds it? | Only 10 rows carry a code-like reference, and the reference column is headed Item ID, SKU, "\", "t" or "Column 1". The website has no SKU field. |
| 8 | Repeated reference | Reference KB30833 appears on more than one row for different bikes. Which is right? | KB30833: data/Road Bike #31 = CANNONDALE Synapse Carbon 4 M Cream vs root/Road bikes in stock #25 = CANNONDALE Synapse Carbon S Crimson |
| 9 | Colours and model years | Please confirm official colour names and model years/generations. The sheets give plain colours (some misspelt) and never a model year. | Example: 'Cream' on the Synapse Carbon 4 row: is it Cannondale's 'Chalk'? Website names use manufacturer colours (e.g. 'Lunar Silver'). |
| 10 | Variants | Keep one website listing per model + colour with sizes combined (the current convention), or one per size? | 210 model/colour candidates come from 328 rows. |
| 11 | Brand field | For distributor-supplied brands, should the website `brand` be the maker (Cannondale) or the distributor (Ensign Sports IGL)? | Existing products are inconsistent (7 of 24 bikes use the distributor). |
| 12 | Second location | Are the 'Andha Showroom' rows in a different location? Can they be sold online? | 9 rows. |
| 13 | Pre-owned bikes | Will used/pre-owned bikes be sold online? If so, who supplies condition notes, photos and prices? | 67 rows come from the Used/Pre-owned sheets, which also hold purchase and sale columns that were deliberately not copied. |
| 14 | Website products not in the lists | What should happen to website bikes that appear in neither workbook (and the two test products)? | 13 real products unmatched, 2 test products. |
| 15 | Images and rights | Where will authorised photos come from for new listings? | No image or image URL exists in either workbook. |
| 16 | Rows with no identity | Please supply the missing models. | 13 rows have no model (some also lack size/colour). |

## 9. Verification performed

| Check | Result | Detail |
| --- | --- | --- |
| zip opens and contains the required parts | pass | 13 parts |
| every XML part is well-formed | pass |  |
| sheet names and order | pass | Summary \| Dealer records \| Website bikes \| Possible duplicates \| Product candidates \| Excluded rows \| Questions \| Method |
| "Summary": row count | pass | 44 read back vs 44 written |
| "Dealer records": row count | pass | 329 read back vs 329 written |
| "Website bikes": row count | pass | 25 read back vs 25 written |
| "Possible duplicates": row count | pass | 96 read back vs 96 written |
| "Product candidates": row count | pass | 211 read back vs 211 written |
| "Excluded rows": row count | pass | 14 read back vs 14 written |
| "Questions": row count | pass | 17 read back vs 17 written |
| "Method": row count | pass | 12 read back vs 12 written |
| classification counts read back equal the analysis | pass | {"Potential new website product":138,"Availability or status unclear":41,"Sold - not available (no listing action)":66,"Missing information prevents publication":13,"Probable match requiring review":19,"Possible duplicate":51} |
| every dealer record appears once (workbook + worksheet + row unique) | pass | 328 unique of 328 |
| source row numbers point at the same brand in the original workbooks | pass | 0 mismatches |
| website bikes: all 24 present with their database IDs | pass | 24 rows |
| every price cell equals the MRP/Price cell of its own source row (no other column used) | pass | 0 mismatches |
| no internal cost / sale / salesperson / incentive value appears in the output (outside the verified price columns) | pass | 44 internal values checked (numbers ≥ 1000 and all text) |
| original workbooks and the backup unchanged during the run | pass | MD5 compared before and after |
| classification counts add up to the record count | pass | 328 of 328 |
| records + non-record rows equal the content rows read | pass | 328 + 13 = 341 |

| Original file | MD5 before | MD5 after | Unchanged |
| --- | --- | --- | --- |
| data/Bikes Stock List.xlsx | d21a819d507e0165425b17d30e1ca645 | d21a819d507e0165425b17d30e1ca645 | yes |
| Probikers Bikes Stock List.xlsx | 58512e4baabf174c4fce9decabb9b475 | 58512e4baabf174c4fce9decabb9b475 | yes |
| existing products backup/products_backup.json | c2c244786d164b2de0ef642cd1e7cacb | c2c244786d164b2de0ef642cd1e7cacb | yes |

## 10. Limitations

- No database, dashboard or live site was accessed. The website side is the public-key backup of 2026-10-27; rows hidden from that key would be missing. Live database permissions were not verified.
- Matching is evidence-based, not proof: with no product codes, even the strongest links need a person to confirm. Colour comparison uses base colour words only, and size comparison cannot translate S/M/L to centimetres.
- Which workbook is newer, whether one row is one bike, and what the unusual status words mean are assumptions listed above; changing them changes the duplicate and availability counts.
- A row counts as a record when it has a brand. Section labels, repeated header rows and stray values are listed on the *Excluded rows* sheet.
- The Excel file was written by a small built-in writer (no Excel was available to open it); it was verified by re-reading it and checking every part is well-formed. Open it once in Excel or LibreOffice to confirm it displays as expected.

## 11. Recommended next step

Send the dealer the *Questions* sheet (it needs short answers, mostly about status words, prices and the two overlapping files), and have the owner decide the website-only bikes and test products. Once answered, re-run `node scripts/reconcile-catalogue.mjs --write` and review the Probable and Duplicate rows together before designing any import.
