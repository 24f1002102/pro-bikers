# ProBikers master inventory: onboarding report

Written for: the ProBikers owner, to approve or correct the proposed changes before anything is uploaded.
Source: `data/ProBikers_Master_Product_Inventory_2026-11-14_v2.xlsx` (157 product rows, 640 recorded units). Website baseline: the product backup (184 products).
Full detail for every row: `data/probikers_master_onboarding_report.xlsx` (sheet **Onboarding**).

**Nothing has been uploaded, changed or published.** This report is for approval.

## Summary

| Classification | Rows | What happens after approval |
|---|---|---|
| EXISTING_WEBSITE_PRODUCT | 21 | Update stock on the existing record; keep its ID, images and price. |
| NEW_WEBSITE_PRODUCT | 117 | Create through the Admin Panel, unpublished until price and images are approved. |
| POSSIBLE_DUPLICATE | 7 | You confirm whether the website listing is this product. |
| VARIANT_MISMATCH | 2 | You confirm the variant before update or create. |
| INCOMPLETE_DATA | 10 | Not uploaded until the missing information is supplied. |

### What blocks publication
- **No row has an approved selling price.** The master leaves that column blank on purpose. Importer MRP is shown for reference only and is not used as a price. 117 new products need a price from you.
- **Images:** none are in the master. New products need official images (manufacturer or authorised distributor); I have not sourced them yet, because that is part of implementation after approval.
- **Categories:** insoles and the Castelli skullcap have no matching website category. Several categories the website already uses (aero-helmets, bar-tape, bells, clamps, fenders, grips, kids-helmets, mirrors, mounts, mtb-helmets, road-helmets, skewers) are not offered in the Admin Panel's category list, so products in them cannot be created or re-filed there without a code change.
- **Stock figures** are as recorded in the master; its own Read Me says they were not independently verified.

## Existing website products: stock update (21)
| Master | Product | Website product | Stock now → proposed | Price kept | Note |
| --- | --- | --- | --- | --- | --- |
| PB-001 | Ravemen K450 Bike Headlight | K450 Front Light | 6 → 10 | ₹3190 | listing has no image |
| PB-004 | Ravemen CR800 Bicycle Light | CR800 Bicycle Light | 2 → 2 | ₹5990 | listing has no image |
| PB-007 | Magicshine ALLTY 2000 OLED Front Light | Allty 2000 Front Light | 1 → 1 | ₹11500 | Brand 'Allty' → 'Magicshine' |
| PB-008 | Syncros Essentials Tail Light | SYN Tailight STL-02 | 1 → 1 | ₹2400 | listing has no image |
| PB-011 | NiteRider Mako 250 Front Bike Light | Mako 250 Headlight | 9 → 6 | ₹2299 | listing has no image |
| PB-015 | Blackburn Dayblazer 400 Front Light | Dayblazer 400 Front Light | 11 → 13 | ₹2999 |  |
| PB-016 | Blackburn Dayblazer 800 Front Light | Dayblazer 800 Front Light | 8 → 11 | ₹4999 |  |
| PB-017 | Blackburn Dayblazer 1100 Front Light | Dayblazer 1100 Front Light | 4 → 5 | ₹7199 |  |
| PB-018 | Crane Rocket Bell (Stealth Black; Large) | Rocket Bicycle Bell | 1 → 1 | ₹1950 | listing has no image |
| PB-019 | Peak Design Mobile Universal Adapter (Charcoal) | Universal Adapter | 2 → 2 | ₹2499 | Add colour 'Charcoal' if confirmed |
| PB-021 | M-Wave Cockpit Plus Handlebar Organiser | Cockpit Plus Handlebar Cockpit | 1 → 3 | ₹999 |  |
| PB-028 | Zipp AM Vuka Clip Riser Kit 25mm (25 mm) | TT Bar Riser Kit | 2 → 1 | ₹2290 |  |
| PB-029 | Token Shark Tail Seat Clamp 34.9mm Black (34.9 mm; Black) | Shark Tail Seat Clamp | 1 → 1 | ₹1990 | listing has no image |
| PB-032 | Syncros Micro Floor Pump (HV (High Volume)) | Micro Floor Pump | 6 → 6 | ₹3760 |  |
| PB-055 | Trek Gel Cork Handlebar Tape (Juniper (Dark Green)) | Gel Cork Handlebar Tape (Juniper) | 1 → 1 | ₹2099 |  |
| PB-056 | Trek Gel Cork Handlebar Tape (Hex Blue) | Gel Cork Handlebar Tape (Hex Blue) | 3 → 3 | ₹2099 |  |
| PB-064 | Probike Barend Grips (Black & Grey / Integrated Bar Ends) | Bar End Grip (Black/Grey) | 3 → 1 | ₹1050 | listing has no image |
| PB-066 | Spirgrips The Original Inner Bar Grip - Road (White / Road Inner Grips) | Inner Bar End Grip (White) | 1 → 1 | ₹599 | Brand 'SprGrips' → 'Spirgrips' |
| PB-068 | SKS Germany Flap Guard (Black / Fork & Stay Guard) | Flap Guard Mudguard | 18 → 12 | ₹950 |  |
| PB-069 | Token SUS/Alloy Skewers Token Logo (Black / 100mm F & 130mm R) | Alloy Skewers (10 mm F / 130 mm R) | 7 → 4 | ₹1390 | Title '10 mm F' → '100 mm F' if confirmed |
| PB-093 | Continental Ultra Sport III Tyre (Black / 700x25C Folding) | Continental Tyre 700X25C \| 28" UltraSport III Black | 20 → 5 | ₹3795 |  |

## Need your check: possible duplicates and variant mismatches (9)
| Master | Product | Classification | Website product | Why |
| --- | --- | --- | --- | --- |
| PB-009 | Topeak VersaMount Water Bottle Cage Mount (set of 2) (Retail pack / set of 2) | POSSIBLE_DUPLICATE | VersaMount Set | Topeak VersaMount. The site describes a handlebar/stem mount; the master describes a water-bottle-cage mount (set of 2). Confirm it is the same item and correct the site description. |
| PB-020 | Silca Nastro Cuscino Bar Tape (3.5 mm; Black) | VARIANT_MISMATCH | Nastro Cuscino Bar Tape | Silca Nastro Cuscino bar tape. Master says 3.5 mm; the master itself flags a 3.5 mm vs 3.75 mm label discrepancy. Site lists no thickness. |
| PB-022 | Knog Oi Luxe Bicycle Bell (Small; Brass) | VARIANT_MISMATCH | Oi Luxe Bicycle Bell | Knog Oi Luxe bell. Master variant is Small / Brass; the site records no size or finish, so which variant the listing shows is unknown. |
| PB-057 | Trek EcoTack Recycled Handlebar Tape (Power Surge / Recycled Foam) | POSSIBLE_DUPLICATE | Gel Cork Handlebar Tape (Power Surge) | Colour 'Power Surge' matches, but the site calls it Gel Cork tape and the master calls it EcoTack Recycled tape (part 5306319). Confirm which model the site listing is. |
| PB-058 | Bontrager GR1 Comp Gravel Tyre (Baha Yellow / 700x40c) | POSSIBLE_DUPLICATE | Gel Cork Handlebar Tape (Baha Yellow) | 'Baha Yellow' is a Bontrager GR1 tyre colourway. The site has 'Trek Gel Cork Handlebar Tape (Baha Yellow)', which may be this tyre mis-listed as tape. |
| PB-059 | Bontrager GR1 Comp Gravel Tyre (Brown Wall / 700x40c) | POSSIBLE_DUPLICATE | Gel Cork Handlebar Tape (Brown Wall) | 'Brown Wall' is a GR1 tyre sidewall. The site has 'Trek Gel Cork Handlebar Tape (Brown Wall)', which may be this tyre mis-listed as tape. |
| PB-061 | Good Horse Handle Bar Tape (Black) | POSSIBLE_DUPLICATE | Classic Bar Tape | Good Horse bar tape. The site's only Good Horse tape is 'Classic Bar Tape' with no colour; the master's naming is limited (black, no part number). |
| PB-062 | Shakes Grip Premium Bracket Hoods (Black / Hard / R8000 & R7000) | POSSIBLE_DUPLICATE | Lock-On Road Bar Grip SH-8000/7000 (Black) | Shakes SH-8000/7000 (black). The master records bracket hoods for Shimano R8000/R7000; the site lists 'Lock-On Road Bar Grip SH-8000/7000 (Black)'. Likely the same item with a wrong site description. |
| PB-065 | Ciclovation Trail Wrap Taped Grip (Fusion Neon Yellow / Black) | POSSIBLE_DUPLICATE | Grip Fusion Bar Grip (Neon Yellow) | Ciclovation Fusion Neon Yellow grip. The master records a 'Trail Wrap Taped Grip' (3628.23107); the site lists a slide-on 'Grip Fusion Bar Grip'. Brand is misspelt 'Ciclovatiton' on the site. |

## Incomplete data (10)
| Master | Product | Qty | What is missing |
| --- | --- | --- | --- |
| PB-002 | Magicshine RN 120 Smart Tail Light | 1 | Packaging label says front light, product is recorded as a tail light: identity must be confirmed. |
| PB-031 | IceToolz Sprocket Cleaning Brush (Up to 10-speed compatibility) | 36 | Quantity 36 includes a 'previous 30' that never existed in the master: stock must be recounted. |
| PB-049 | Rockbros Bicycle Handlebar Tape (Unverified SKU) (Black (+2 unallocated units)) | 2 | Product identity/SKU not verified; quantity provisional. |
| PB-053 | Rockbros Bike Handlebar Tapes (Unverified SKU) (White) | 1 | Product identity/SKU not verified; quantity provisional. |
| PB-072 | Pro's Pro Handlebar Tape (Color Unverified / Silicone+EVA) | 1 | Colour not verified; may be one of the two Pro's Pro tapes already on the site (Yellow, Wood). |
| PB-077 | Prologo Kappa PAS T2.0 Saddle *(Mismatched Card)* (Black / PAS Channel, T2.0 Rails) | 1 | Product card mismatched; identity and price need confirmation. |
| PB-083 | Prologo Kappa RS / PAS Saddle *(Mismatched Card)* (Black / Relief Channel, CrMo) | 1 | Product card mismatched; identity and price need confirmation. |
| PB-086 | Selle Royal Freeway Saddle (Black / Classic Series) | 0 | Quantity 0 and 'pending confirmation' in the source. |
| PB-101 | Vittoria Zaffiro Evo Tube Type Tyre (28c) (Sidewall Unspecified / 700x28c) | 2 | Sidewall colour not specified. |
| PB-102 | Vittoria Zaffiro Evo Tube Type Tyre (32c) (Sidewall Unspecified / 700x32c) | 3 | Sidewall colour not specified. |

## New website products (117)
All are blocked on an approved selling price and official images. Proposed type/category uses the Admin Panel keys (`*` = key used on the website but missing from the Admin Panel list).
| Master | Brand | Product | Variant | Part no. / SKU | Barcode | Qty | Type / category | Also missing |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PB-003 | Ravemen | FR160 Out-Front Bike Mount Light |  | FR160 | yes | 1 | accessory / lights | manufacturer SKU, specifications |
| PB-005 | MERIDA | Reacto SP Rear Light |  | 2129002103 | yes | 2 | accessory / lights | specifications |
| PB-006 | Ravemen | ABF01 Anti-Theft Bike Finder |  | ABF01 | yes | 3 | accessory / locks | manufacturer SKU, specifications |
| PB-010 | Brompton | Quad Lock Phone Mount with Universal Adaptor |  | Q102653 | no | 1 | accessory / mounts* | barcode, specifications |
| PB-012 | CatEye | AMPP 1700 Headlight |  | HL-EL1700RC; 5346010 | yes | 1 | accessory / lights | specifications |
| PB-013 | Blackburn | Click USB Rear Light |  | 7074412 | yes | 8 | accessory / lights | specifications |
| PB-014 | Blackburn | 2'Fer Front or Rear Light |  | 7064519 | yes | 14 | accessory / lights | specifications |
| PB-023 | Elite | Kit Crono CX (FRP Cage + Aero Bottle) |  | 0206517 | yes | 5 | accessory / hydration |  |
| PB-024 | IceToolz | Amaze-19 Multi-Tool Set |  | 95A7 | yes | 2 | accessory / tools | specifications |
| PB-025 | Bontrager | BITS Integrated Multi-Tool |  | 593774 | yes | 3 | accessory / tools | specifications |
| PB-026 | IceToolz | Y-Type Multi-Tool |  | 70J2 | yes | 1 | accessory / tools | specifications |
| PB-027 | Rockbros | Wood Side-Plate Folding Multi-Tool |  | 43210047001 | no | 3 | accessory / tools | barcode |
| PB-030 | Zipp | AM Vuka Clip Riser Kit 10mm | 10 mm | 00.6618.169.001 | yes | 1 | component / cockpit |  |
| PB-033 | Giyo | Pump | Silver alloy finish | GMC-04 L | no | 1 | accessory / pumps | barcode |
| PB-034 | Giyo | Pump | Black matte finish | GMC-04 L | no | 4 | accessory / pumps | barcode |
| PB-035 | Van Rysel | Pedal Autoroad EDR-K | Black; Look Keo compatible | 5658943 | yes | 2 | component / pedals |  |
| PB-036 | Castelli | Espresso Glove (Gel) | Size M; Blue | Gel | no | 1 | apparel / gloves | manufacturer SKU, barcode |
| PB-037 | Castelli | Espresso Glove (Gel) | Size M; Brown | Gel | no | 1 | apparel / gloves | manufacturer SKU, barcode |
| PB-038 | Castelli | Rosso Corsa Pro V Glove (Gel) | Size S; Black | RC PRO V / Gel | no | 2 | apparel / gloves | manufacturer SKU, barcode |
| PB-039 | Castelli | Competizione 3 Glove | Size XL; Blue | Competizione 3 | no | 2 | apparel / gloves | manufacturer SKU, barcode |
| PB-040 | Castelli | Competizione 3 Glove | Size 2XL; Blue | Competizione 3 | no | 1 | apparel / gloves | manufacturer SKU, barcode |
| PB-041 | Castelli | Premio Evo Glove (Gel) | Brown; Size M | 4525022 | no | 1 | apparel / gloves | barcode |
| PB-042 | Castelli | Premio Evo Glove (Gel) | Brown; Size L | 4525022 | no | 1 | apparel / gloves | barcode |
| PB-043 | Castelli | Premio Evo Glove (Gel) | Brown; Size XL | 4525022 | no | 1 | apparel / gloves | barcode |
| PB-044 | Castelli | Premio Evo Glove (Gel) | Black; Size S | 4525022 | no | 1 | apparel / gloves | barcode |
| PB-045 | Castelli | Premio Evo Glove (Gel) | Black; Size M | 4525022 | no | 1 | apparel / gloves | barcode |
| PB-046 | Castelli | Premio Evo Glove (Gel) | Black; Size L | 4525022 | no | 1 | apparel / gloves | barcode |
| PB-047 | Castelli | Premio Evo Glove (Gel) | Black; Size XL | 4525022 | no | 1 | apparel / gloves | barcode |
| PB-048 | Rockbros | Bicycle Handlebar Tape | Black / PU+EVA | 71240004018 | yes | 18 | accessory / bar-tape* |  |
| PB-050 | Rockbros | Bicycle Handlebar Tape | Black Blue / PU+EVA | BDTK-BKBL | yes | 2 | accessory / bar-tape* |  |
| PB-051 | Rockbros | Bike Handlebar Tapes | Apricot Orange / Velvet PU+EVA | 71240004013 | yes | 1 | accessory / bar-tape* |  |
| PB-052 | Rockbros | Bike Handlebar Tapes | Grey / Velvet PU+EVA | 71240004014 | yes | 3 | accessory / bar-tape* |  |
| PB-054 | PRO | Sport Control Team Handlebar Tape | Black / 3.0mm EVA | PRTA0068 | yes | 5 | accessory / bar-tape* |  |
| PB-060 | Selle SMP | Bar Tape Grip Gel 2.0 | White / 3.0mm |  | yes | 1 | accessory / bar-tape* | model/part no., manufacturer SKU, specifications |
| PB-063 | R2 | Handle Grip 135mm Alloy Blk Clamp | Black / 135mm Lock-On | HL-G310 | no | 5 | accessory / grips* | barcode, specifications |
| PB-067 | SKS Germany | Spoiler XXL 35 mm / Mud Flap | Black / XXL 35mm | 11070 | yes | 1 | accessory / fenders* | specifications |
| PB-070 | SKS Germany | S-Guard | Black / Saddle Splash Guard | 11654 | yes | 9 | accessory / fenders* | specifications |
| PB-071 | MERIDA | Bartape Road Expert | White / VexGel Foam | A2057000022 | yes | 1 | accessory / bar-tape* | specifications |
| PB-073 | Syncros | Capilano Urban Memory Foam Saddle | Black / M/L (190mm) | 288234-0001009 | yes | 6 | component / saddles |  |
| PB-074 | Syncros | Capilano Urban Gel Saddle | Black / S/M Gel | 288235-0001007 | no | 3 | component / saddles | barcode |
| PB-075 | PRO | Stealth Offroad Sport Saddle | Black/Grey / 142mm CrMo | PRSA0400 | yes | 2 | component / saddles | specifications |
| PB-076 | PRO | Sirin Women's Saddle | Black / Women's |  | yes | 1 | component / saddles | model/part no., manufacturer SKU, specifications |
| PB-078 | Selle Italia | Novus Superflow Endurance TM Saddle | Black / Size L3 / Manganese | L3 | yes | 2 | component / saddles | specifications |
| PB-079 | Selle Italia | Novus Boost Evo Gravel TM Superflow | Black / Size L3 / Gravel | L3 | yes | 1 | component / saddles | specifications |
| PB-080 | Selle SMP | VT30C Saddle | Black / Compact VT30C | VT30C Black | yes | 2 | component / saddles | specifications |
| PB-081 | Selle SMP | TRK Medium Saddle | Black Matt / Medium | ZSTT03MEDIUM-NE | yes | 1 | component / saddles | specifications |
| PB-082 | Selle Royal | Ariel Saddle | Brown | A056HR0000067 | no | 2 | component / saddles | barcode, specifications |
| PB-084 | Selle Royal | MTB Lookin Saddle | Black with Red Accents | 5200UR0A1096-90 | no | 4 | component / saddles | barcode, specifications |
| PB-085 | Brooks | Cambium C13 Saddle | Black / All Weather | C13 All Weather | no | 1 | component / saddles | barcode, specifications |
| PB-087 | ASSOS | MILLE GT Bib Shorts C2 | Black / Men's XS | 11.10.231.18 | no | 2 | apparel / bib-shorts | barcode |
| PB-088 | ASSOS | MILLE GT Bib Shorts C2 | Black / Men's S | 11.10.231.18 | yes | 1 | apparel / bib-shorts |  |
| PB-089 | ASSOS | MILLE GT Bib Shorts C2 | Black / Men's XL | 11.10.231.18 | no | 1 | apparel / bib-shorts | barcode |
| PB-090 | ASSOS | UMA GT Bib Shorts C2 | Black / Women's XS | 12.10.235.18 | yes | 1 | apparel / bib-shorts |  |
| PB-091 | ASSOS | UMA GT Bib Shorts C2 | Black / Women's XXL | 12.10.235.18 | no | 1 | apparel / bib-shorts | barcode |
| PB-092 | Castelli | Premio Black Bibshort | Black (010) / Men's XXL | 4521002 | yes | 2 | apparel / bib-shorts | specifications |
| PB-094 | Scotia | Elite Tyre (28C) | Black / 700x28C Folding |  | no | 6 | component / tyres-tubes | model/part no., manufacturer SKU, barcode, specifications |
| PB-095 | Scotia | Elite Tyre (25C) | Black / 700x25C Folding |  | no | 2 | component / tyres-tubes | model/part no., manufacturer SKU, barcode, specifications |
| PB-096 | Scotia | Elite Tyre (23C) | Black / 700x23C Folding |  | no | 5 | component / tyres-tubes | model/part no., manufacturer SKU, barcode, specifications |
| PB-097 | Scotia | Elite Tyre (32C) | Black / 700x32C Folding |  | no | 5 | component / tyres-tubes | model/part no., manufacturer SKU, barcode, specifications |
| PB-098 | Scotia | Elite Tyre (35C) | Black / 700x35C Folding |  | no | 1 | component / tyres-tubes | model/part no., manufacturer SKU, barcode, specifications |
| PB-099 | Vittoria | Zaffiro Evo Tube Type Tyre (23c) | Black / 700x23c Folding | 11A00938 | yes | 10 | component / tyres-tubes | specifications |
| PB-100 | Vittoria | Zaffiro Evo Tube Type Tyre (25c) | Tan Wall / 700x25c Folding | 11A00942 | yes | 8 | component / tyres-tubes | specifications |
| PB-103 | Vittoria | Zaffiro Evo Tube Type Tyre (23c Red) | Red / 700x23c Folding |  | no | 1 | component / tyres-tubes | model/part no., manufacturer SKU, barcode, specifications |
| PB-104 | Goodyear | Vector 4Seasons Tubeless Complete | Black / 700x28c Tubeless | GR.012.28.622.V003.R | yes | 2 | component / tyres-tubes | specifications |
| PB-105 | Pirelli | P7 Sport Tyre | Black / 700x26c Clincher | 4020800 | yes | 1 | component / tyres-tubes | specifications |
| PB-106 | Pirelli | P ZERO Velo Tyre | Black / 700x28C Clincher |  | no | 1 | component / tyres-tubes | model/part no., manufacturer SKU, barcode, specifications |
| PB-107 | Zéfal | 2 Rim Tapes MTB (27.5") | Green / 27.5" / 20mm Soft PVC | 9316 | no | 15 | component / tyres-tubes | barcode, specifications |
| PB-108 | Zéfal | 2 Rim Tapes MTB (26") | Red / 26" / 18mm Soft PVC | 9354 | no | 14 | component / tyres-tubes | barcode, specifications |
| PB-109 | Zéfal | 2 Rim Tapes Road (700c) | Grey / 700c / 16mm Soft PVC | 9350 | no | 7 | component / tyres-tubes | barcode, specifications |
| PB-110 | Kenda | Valkyrie Elite Tyre | Black / 700x28c Road | K1160A | no | 1 | component / tyres-tubes | barcode, specifications |
| PB-111 | Vittoria | Zaffiro Pro Home Trainer Tyre | Full Red / 700x23c Trainer | 111.330.17.23.222BX | yes | 1 | component / tyres-tubes | specifications |
| PB-112 | Syncros | Tailor Cage 3.0 Left Hand Entry | 6519222 | 286502-6519222 | yes | 3 | accessory / hydration |  |
| PB-113 | Trek | Elite Recycled Water Bottle Cage |  | 5322915 | yes | 2 | accessory / hydration |  |
| PB-114 | Syncros | Tailor Cage 3.0 Left Hand Entry | 0036222 | 280302-0036222 | yes | 2 | accessory / hydration |  |
| PB-115 | Trek | Elite Recycled Water Bottle Cage |  | 5322921 | yes | 4 | accessory / hydration |  |
| PB-116 | Trek | Elite Recycled Water Bottle Cage |  | 5322914 | no | 4 | accessory / hydration | barcode |
| PB-117 | Rockbros | Aluminum Bicycle Bottle Cage | red | 31210030004-red | yes | 3 | accessory / hydration |  |
| PB-118 | Syncros | Tailor Cage 3.0 Left Hand Entry | 0002222 | 280302-0002222 | yes | 1 | accessory / hydration |  |
| PB-119 | Rockbros | Saddle Bag Cage |  | 31210013001 | yes | 5 | accessory / hydration |  |
| PB-120 | Rockbros | Aluminum Bicycle Bottle Cage |  | 31210030001 | yes | 28 | accessory / hydration |  |
| PB-121 | Castelli | Fast Feet 2 Shoecover | 001 | 4522036-001 | yes | 3 | apparel / shoe-covers |  |
| PB-122 | Castelli | Summer Skullcap | 001 | 4516043-001 | yes | 1 | apparel / (none: no headwear category) |  |
| PB-123 | Castelli | Fast Feet TT Shoecover |  | 4520024 | no | 1 | apparel / shoe-covers | barcode |
| PB-124 | Trek | Lidl-Trek Team Water Bottle |  | 5319135 | yes | 6 | accessory / hydration |  |
| PB-125 | Elite | Fly INEOS Grenadier Water Bottle |  | 016041822 | yes | 7 | accessory / hydration |  |
| PB-126 | Elite | Fly MACX Champion Fuel Water Bottle |  | 016043126 | yes | 3 | accessory / hydration |  |
| PB-127 | Elite | Fly Groupama FDJ Water Bottle |  | 016041449 | yes | 3 | accessory / hydration |  |
| PB-128 | Elite | Fly Alpecin Deceuninck Water Bottle |  | 16041229 | yes | 3 | accessory / hydration |  |
| PB-129 | Elite | Fly Tour de France Polka Dot Water Bottle |  | 01604183 | yes | 1 | accessory / hydration |  |
| PB-130 | Elite | Fly Bahrain Victorious Water Bottle |  | 016043236 | yes | 3 | accessory / hydration |  |
| PB-131 | Zéfal | Trekking 700 Water Bottle | Red | 1610-Red | yes | 3 | accessory / hydration |  |
| PB-132 | Zéfal | Trekking 700 Water Bottle | Blue | 1428-Blue | yes | 2 | accessory / hydration |  |
| PB-133 | CamelBak | Podium Chill 21oz Bike Bottle | 1874 | CB-1874 | yes | 2 | accessory / hydration |  |
| PB-134 | CamelBak | Podium Chill 21oz Bike Bottle | Teal | 10350037-D-Teal | no | 4 | accessory / hydration | barcode |
| PB-135 | CamelBak | Podium Chill 21oz Bike Bottle | Grey | 10350037-D-Grey | no | 3 | accessory / hydration | barcode |
| PB-136 | CamelBak | Podium 21oz Bike Bottle |  | Mercury Deep Sea | yes | 3 | accessory / hydration |  |
| PB-137 | Trek | Star Print Team Water Bottle | Stars | 5319134-Stars | yes | 6 | accessory / hydration |  |
| PB-138 | Trek | Voda Ice Team Water Bottle |  | Stars & Stripes | yes | 1 | accessory / hydration |  |
| PB-139 | Elite | Fly Vuelta España Water Bottle |  | 016041861 | yes | 5 | accessory / hydration |  |
| PB-140 | Elite | Fly Giro d'Italia Water Bottle |  | 016041258 | yes | 3 | accessory / hydration |  |
| PB-141 | Elite | Fly Jayco AlUla Water Bottle |  | 016041479 | yes | 4 | accessory / hydration |  |
| PB-142 | Elite | Fly Tudor Pro Cycling Team Water Bottle |  | 016041851 | yes | 2 | accessory / hydration |  |
| PB-143 | Elite | Fly UAE ADQ Water Bottle |  | 016041695 | yes | 2 | accessory / hydration |  |
| PB-144 | Elite | Fly Team DSM-Firmenich PostNL |  | 016041492 | yes | 1 | accessory / hydration |  |
| PB-145 | Elite | Fly Vuelta España Water Bottle | Black | 016041803-Black | yes | 1 | accessory / hydration |  |
| PB-146 | Alligator | Brake Shoes Road Block Cartridge |  | Carbon Rim | no | 3 | component / brakes | barcode |
| PB-147 | Alligator | Brake Shoes Road 50mm | 322 DIY | RD-322 DIY | no | 8 | component / brakes | barcode |
| PB-148 | Alligator | Organic Disc Brake Pads | 042 DIY | HK-042 DIY | no | 47 | component / brakes | barcode |
| PB-149 | Kool-Stop | Mountain Threaded Dual Brake Pads | MTTDL | KS-MTTDL | yes | 8 | component / brakes |  |
| PB-150 | Ashima | Organic Disc Brake Pads | S | AD0106-OR-S | yes | 40 | component / brakes |  |
| PB-151 | Zéfal | Tire Lever Black |  | DP20 / 2001A | yes | 5 | accessory / tools |  |
| PB-152 | Zéfal | Tire Lever Tricolor |  | DP20 / 2001B | yes | 6 | accessory / tools |  |
| PB-153 | IceToolz | AirFill CO2 Inflator & Tubeless Repair Kit |  | A812F | yes | 3 | accessory / tools |  |
| PB-154 | Superfeet | Orange High-Impact Performance Insole |  |  | no | 1 | apparel / (none: no insole category) | model/part no., manufacturer SKU, barcode |
| PB-155 | Superfeet | Blue Everyday Comfort Insole |  |  | no | 2 | apparel / (none: no insole category) | model/part no., manufacturer SKU, barcode |
| PB-156 | Superfeet | Pain Relief Everyday Insoles |  |  | no | 1 | apparel / (none: no insole category) | model/part no., manufacturer SKU, barcode |
| PB-157 | Superfeet | Yellow Control Power & Performance Insole |  |  | no | 1 | apparel / (none: no insole category) | model/part no., manufacturer SKU, barcode |

## Proposed corrections to existing website records (6)
| Master | Website product | Correction |
| --- | --- | --- |
| PB-007 | Allty 2000 Front Light | Brand 'Allty' → 'Magicshine' |
| PB-019 | Universal Adapter | Add colour 'Charcoal' if confirmed |
| PB-022 | Oi Luxe Bicycle Bell | Brand 'KNOG' → 'Knog' (consistency) |
| PB-065 | Grip Fusion Bar Grip (Neon Yellow) | Brand 'Ciclovatiton' → 'Ciclovation' (all 11 site rows) |
| PB-066 | Inner Bar End Grip (White) | Brand 'SprGrips' → 'Spirgrips' |
| PB-069 | Alloy Skewers (10 mm F / 130 mm R) | Title '10 mm F' → '100 mm F' if confirmed |

## Website products not in this master (132)
These 132 accessories/apparel/components (mostly helmets, shoes and bar tape) were not in either stock-count batch. **No change is proposed**: absence from this count is not taken as zero stock. List: `data/probikers_master_onboarding_report.xlsx`, sheet **Website not in master**.

## Questions for you
1. **Selling prices:** please supply approved prices for the 117 new products (or approve a rule, e.g. "use importer MRP" — not applied without your say-so).
2. **Stock updates:** approve the 21 stock changes on existing listings, using the master's recorded counts?
3. **Duplicates/variants:** answer the 9 checks above (especially the two "Gel Cork tape" listings named after GR1 tyre colours).
4. **Categories:** where should insoles and the skullcap go? Should the Admin Panel's list be extended with the keys the website already uses?
5. **Images:** approve sourcing from official manufacturer/distributor sites for new products. Note: many existing listings use images hosted on other retailers' sites; tell me if you want those reviewed.

## Checks run
- PASS: every master row read (157 rows)
- PASS: product IDs unique
- PASS: every row has exactly one classification
- PASS: no website product matched to two master rows as the SAME product
- PASS: every hand match refers to a master row
- PASS: no selling price invented (master selling-price column is blank for every row)
- PASS: master contains no bicycles (bicycle reconciliation reused, not repeated)
- PASS: master, backup and bicycle reconciliation unchanged during the run (MD5 compared)

Regenerate: `node scripts/build-onboarding-report.mjs --write`
