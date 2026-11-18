# Pro-Bikers Website Item Catalog & Taxonomy Document

This document provides a comprehensive inventory and classification of all item categories, subcategories, product types, and services available across the **Pro-Bikers** platform.

---

## 1. High-Level Catalog Architecture

All commercial inventory and offerings in the Pro-Bikers application are organized under **4 core product types**, supplemented by **special inventory categories**, **rental bikes**, and **workshop service packages**:

```mermaid
graph TD
    PB[Pro-Bikers Store Catalog]
    PB --> BIKES[1. Bicycles - type: bike]
    PB --> COMP[2. Components - type: component]
    PB --> APP[3. Apparels - type: apparel]
    PB --> ACC[4. Accessories - type: accessory]
    PB --> SALE[5. Sale & Clearance Deals]
    PB --> RENT[6. Rental Bikes]
    PB --> SERV[7. Workshop Service Packages]
```

---

## 2. Category Breakdown by Product Type

### 2.1 Bicycles (`type: "bike"`)
Found under `/shop` and `/shop/:category`. Source files: [`bikes.ts`](file:///c:/Users/HP/Desktop/pro-bikers/src/data/bikes.ts), [`Header.tsx`](file:///c:/Users/HP/Desktop/pro-bikers/src/components/Header.tsx), [`Shop.tsx`](file:///c:/Users/HP/Desktop/pro-bikers/src/pages/Shop.tsx).

| Category Name | System Key | Description & Target Use |
| :--- | :--- | :--- |
| **Race Road Bikes** | `race-road` | Aerodynamic, lightweight drop-bar performance road bicycles engineered for high speed, racing, and tarmac hill climbs. |
| **Endurance Road Bikes** | `endurance-road` | Long-distance road bikes with relaxed endurance geometry and enhanced vibration damping. |
| **Gravel & Adventure Bikes** | `gravel` | Drop-bar adventure bikes with wide tyre clearance for mixed tarmac, dirt roads, and unpaved trails. |
| **Mountain Bikes (MTB)** | `mtb` | Hardtail and full-suspension bikes for cross-country (XC), single-tracks, and technical trails. |
| **City & Fitness Bikes** | `city-fitness` | Lightweight flat-bar urban bikes tailored for fitness riding, paved pathways, and workouts. |
| **Hybrid Bikes** | `hybrid` | Versatile, upright multi-terrain cycles for daily commuting, leisurely spins, and weekend trail exploration. |
| **Triathlon / TT Bikes** | `triathlon` | Aerodynamic time-trial and multisport triathlon bicycles featuring aero cockpit bars and aggressive geometry. |
| **Track Bikes** | `track` | Fixed-gear, single-cog velodrome and track racing bicycles (Pista). |
| **E-Bikes** | `ebikes` | Electric pedal-assist bicycles featuring integrated battery packs and mid-drive or hub motors. |
| **Frame Sets** | `framesets` | High-performance standalone frames (Carbon, Titanium, Alloy) for custom enthusiast builds. |
| **Kids & Junior Bikes** | `kids` | 20" and 24" wheel bicycles, youth geometry frames, and balance bikes for young riders. |
| **Pre-Owned Bikes** | `pre-owned` | Certified second-hand bicycles, inspected, tuned, and tested by Pro-Bikers master mechanics. |
| **Restoration Bikes** | `restoration` | Classic, vintage, and heritage bicycles restored with period-accurate components and modern reliability. |
| **Additional Shop Types** | `folding`, `bmx`, `single-speed`, `womens` | Specialized urban, foldable, BMX, single-speed, and women-specific geometry frames. |

**Associated Bike Brands:**  
*Trek, Scott, Merida, Lapierre, Colnago, Cannondale, BMC, Cervelo, Specialized, Wilier, Polygon, Surly, Avanti, Pinarello, BH, Argon 18, Marin, Look, Guerciotti, Cipollini, Bergamont, Giant, GT, Firefox, Veloce, Schwinn, Java, Titanium.*

---

### 2.2 Components (`type: "component"`)
Found under `/components`. Source files: [`components.ts`](file:///c:/Users/HP/Desktop/pro-bikers/src/data/components.ts), [`CategoryListingPage.tsx`](file:///c:/Users/HP/Desktop/pro-bikers/src/pages/CategoryListingPage.tsx).

| Category | Category Key | Subcategories / Item Classes | Major Brands |
| :--- | :--- | :--- | :--- |
| **Groupsets** | `groupsets` | Road Groupsets, MTB Groupsets, Gravel Groupsets, Electronic Di2 / AXS Systems | Shimano, SRAM, Campagnolo, MicroSHIFT |
| **Drivetrain** | `drivetrain` | Cranksets & Chainrings, Rear Derailleurs, Front Derailleurs, Shift / Brake Levers | Shimano, SRAM, Campagnolo, Rotor, FSA |
| **Brakes** | `brakes` | Hydraulic Disc Brakes, Mechanical Disc Brakes, Rim Brake Calipers, Disc Rotors & Brake Pads | Shimano, SRAM, Magura, TRP, Campagnolo, Galfer, SwissStop |
| **Wheels** | `wheels` | Carbon Road Wheelsets, Alloy Road Wheelsets, MTB & Gravel Wheels, Hubs, Spokes & Quick Releases | DT Swiss, Zipp, Mavic, Shimano, Campagnolo, Enve, Vision, Roval |
| **Tyres & Tubes** | `tyres-tubes` | Road Tyres (Clincher & Tubeless), Gravel & MTB Tyres, Inner Tubes & TPU Tubes, Tubeless Valves & Sealant | Continental, Maxxis, Schwalbe, Pirelli, Vittoria, Tubolito |
| **Pedals** | `pedals` | Clipless Road Pedals, Clipless MTB Pedals, Flat / Platform Pedals, Cleats & Replacement Spares | Shimano, Look, Time, Crankbrothers, Speedplay, Garmin |
| **Saddles** | `saddles` | Road Performance Saddles, MTB & Enduro Saddles, Triathlon / TT Saddles, Short-Nose & Ergonomic Saddles | Selle Italia, Fizik, Prologo, Specialized, Bontrager, Brooks |
| **Handlebars** | `handlebars` | Drop Bars (Road / Gravel Flare), Flat Bars & Riser Bars, Aero & TT Extensions, Handlebar Tape & Plugs | Deda, Zipp, PRO, 3T, FSA, Ritchey, Enve |
| **Stems** | `stems` | Alloy Lightweight Stems, Carbon Stems, Integrated Cable Routing Stems | Deda, Zipp, PRO, Ritchey, FSA, Kalloy |
| **Seat Posts** | `seat-posts` | Carbon Seatposts, Alloy Seatposts, Dropper Seatposts & Remotes, Seat Clamps & Adapters | Deda, Zipp, PRO, RockShox, Fox, Thomson |
| **Chains** | `chains` | 12-Speed Chains, 11-Speed Chains, 9 & 10-Speed Chains, Missing Links & Chain Pins | Shimano, SRAM, KMC, Campagnolo, YBN |
| **Cockpit** | `cockpit` | One-Piece Integrated Carbon Cockpit, Integrated Headset & Spacers, GPS Out-Front Mounts, Handlebar Grips | Deda, PRO, Zipp, Syncros, Ritchey, Vision |
| **Cassettes** | `cassettes` | 12-Speed Road & MTB Cassettes, 11-Speed Road Cassettes, 10 & 9-Speed Cassettes, Freehub Bodies & Lockrings | Shimano, SRAM, SunRace, Campagnolo, Garbaruk |
| **Bottom Brackets** | `bottom-brackets` | Threaded BSA / Italian, PressFit (BB86 / BB92 / PF30), T47 Inboard / Outboard, Ceramic Bearing Upgrades | Shimano, SRAM, CeramicSpeed, Token, Wheels Manufacturing, Chris King |
| **Small Parts** | `small-parts` | Rear Derailleur Hangers, Brake & Shift Cables / Housings, Titanium & Alloy Bolts, Thru Axles & Skewers | Shimano, SRAM, Jagwire, Wheels Manufacturing, KCNC |
| **Shimano Systems** | `shimano` | Dura-Ace R9200 Di2, Ultegra R8100 Di2, 105 R7100 / Di2, GRX RX820, XT M8100 / XTR, Deore / Cues | Shimano |
| **SRAM Systems** | `sram` | RED AXS, Force AXS, Rival AXS, XX / X0 Eagle Transmission, GX Eagle AXS, Apex AXS / 1x | SRAM |

---

### 2.3 Cycling Apparels (`type: "apparel"`)
Found under `/apparels`. Source files: [`accessories.ts`](file:///c:/Users/HP/Desktop/pro-bikers/src/data/accessories.ts), [`brands.ts`](file:///c:/Users/HP/Desktop/pro-bikers/src/data/brands.ts).

| Category Name | System Key | Typical Offerings & Uses | Supported Brands |
| :--- | :--- | :--- | :--- |
| **Cycling Jerseys** | `jerseys` | Aero race-fit jerseys, club-fit jerseys, short sleeve summer jerseys, thermal long sleeve jerseys. | Castelli, Gambit, Probikers-Prong Horn, Polygon, Probikers-Psychallov |
| **Cycling Shorts** | `shorts` | Padded waist shorts, liner shorts, and relaxed commuter shorts. | Castelli, Shimano, Apace, Scott |
| **Cycling Bib Shorts** | `bib-shorts` | High-density chamois bib shorts for endurance rides and pro racing. | Castelli, Gambit, Shimano, Sportful, Scott, Gist, Assos, Prong Horn, 2XU, Apace, Tenn, RBX, Bianchi |
| **Gloves** | `gloves` | Padded short-finger mitts and long-finger windproof / MTB gloves. | Castelli, Zakpro, Prong Horn, Giro |
| **Socks** | `socks` | Breathable moisture-wicking and aero cycling socks. | Castelli, Apace, Prong Horn, Defeet, Specialized, Shimano |
| **Eyewear** | `eyewear` | UV-blocking, photochromic, and interchangeable lens sports sunglasses. | Oakley, 100%, Scicon, Rudy Project, POC, Tifosi |
| **Jackets / Rainwear** | `jackets-rainwear` | Packable windbreaker vests, high-visibility thermal jackets, and waterproof rain capes. | Castelli, Sportful, Gore Wear, Scott, Shimano |
| **Triathlon Suits** | `triathlon` | Quick-dry one-piece and two-piece trisuits with swim-bike-run chamois. | 2XU, Castelli, Zone3, Huub, Orca, Prong Horn |
| **Arm Covers** | `arm-covers` | UV protection sun sleeves and thermal fleece arm warmers. | Castelli, Apace, Prong Horn |
| **Leg Covers** | `leg-covers` | Knee warmers and full-length thermal leg sleeves. | Castelli, Apace, Prong Horn |
| **Cycling Shoes** | `shoes` | 3-bolt road clipless shoes, 2-bolt SPD MTB/gravel shoes, and flat pedal shoes. | Shimano, Sidi, Giro, Specialized, Scott |
| **Cycling Shoe Covers** | `shoe-covers` | Aero booties, water-resistant overshoes, and winter toe covers. | Castelli, Shimano, Giro |

---

### 2.4 Cycling Accessories (`type: "accessory"`)
Found under `/accessories`. Source files: [`accessories.ts`](file:///c:/Users/HP/Desktop/pro-bikers/src/data/accessories.ts), [`brands.ts`](file:///c:/Users/HP/Desktop/pro-bikers/src/data/brands.ts).

| Category Name | System Key | Subcategories / Types Included | Major Brands |
| :--- | :--- | :--- | :--- |
| **Helmets** | `helmets` | Aero Helmets, Road Helmets, MTB Trail Helmets, Commuter Helmets, Kids Helmets | HJC, Giro, Bell, Trek, Gist, Kask, Bontrager, Lazer, Met, Scott, Abus, POC, Raleigh, Zakpro |
| **Lights** | `lights` | High-lumen Front Headlights, Rear Daytime Flashing Tail Lights, Combo Light Sets, GPS/GoPro Mounts | Cat-eye, Blackburn, Magicshine, Ravemen, NiteRider, Knog, Syncros, 91 |
| **Pumps** | `pumps` | High-pressure Floor Pumps, Hand Mini-Pumps, CO2 Cartridge Inflators, Suspension Shock Pumps | Topeak, Lezyne, Bontrager, Birzman, Giyo, Park Tool |
| **Locks** | `locks` | High-security Cable Locks, Heavy-duty U-Locks, Hardened Chain Locks, Compact Folding Locks | Abus, Kryptonite, Hiplok, Master Lock, Giant |
| **Tools** | `tools` | Multi-Tools (Hex/Torx), Preset & Adjustable Torque Wrenches, Chain Breakers & Pliers, Tyre Levers, Workshop Workstands | Park Tool, Topeak, Lezyne, Birzman, Shimano PRO, Feedback Sports |
| **Bike Care** | `bike-care` | Biodegradable Cleaners & Degreasers, Wet/Dry Chain Lubes & Hot Wax, Polish & Frame Protective Films, Detailing Brush Kits | Muc-Off, Finish Line, Squirt, WD-40 Bike, Shimano, Morgan Blue |
| **Bike Storage** | `bike-storage` | Wall Mount Hangers, Floor Display Stands, Ceiling Pulley Hoists, Indoor/Outdoor All-Weather Bike Covers | Feedback Sports, Topeak, Saris, Delta Cycle, Steadyrack |
| **Bags & Luggage** | `bags` | Aerodynamic Saddle Bags, Handlebar Packs, Top-Tube & Frame Bags, Bikepacking Packs | Trek, Bontrager, Topeak, Ortlieb |
| **Hydration** | `hydration` | BPA-Free Ergonomic Squeeze Bottles, Carbon & Composite Bottle Cages, Side-load Cages | Trek, Zipp, Topeak, Zefal, Probike, Krutials |
| **Car Racks** | `car-racks` | Trunk-mounted Bike Carriers, Roof Crossbar Trays, Tow-bar / Hitch Carriers | Thule, Saris, Yakima |
| **Record Your Training (Tech)** | `training-tech` | GPS Cycling Computers, Cadence & Speed Sensors, Out-Front Mounts, Dual-Band Heart Rate Monitors, Crank/Pedal Power Meters, Smartwatches, Bone-conduction Earphones | Garmin, Wahoo, Bryton, Magene |
| **Indoor Training** | `indoor-training` | Direct-Drive Smart Trainers & Rollers, Heavy-Duty Floor Sound Mats, Front Wheel Risers, Sweat Guards & Sensors | Wahoo, Tacx, Elite, Minoura, Magene |

---

## 3. Special Sale & Clearance Classifications

Found under `/sales`. Source file: [`saleCategories.ts`](file:///c:/Users/HP/Desktop/pro-bikers/src/data/saleCategories.ts).

| Sale Category | Key | Badge Label | Inventory Type & Qualification |
| :--- | :--- | :--- | :--- |
| **All Sale Deals** | `all` | *All Deals* | Aggregated view of all markdown bikes, components, gear, and exclusive showroom promotions. |
| **Demo & Display** | `demo-display` | `Showroom` | Showroom floor display units and test-ride bikes, professionally checked with manufacturer warranty. |
| **Special Offers** | `special-offers` | `Hot Deals` | Promotional markdowns, seasonal discount campaigns, and bundled savings packages. |
| **Pre-Loved Bikes** | `pre-loved` | `Certified` | Certified pre-owned bicycles, fully inspected, serviced, and tuned by master technicians. |
| **Open Box** | `open-box` | `Save More` | Customer returns or unsealed packaging in 100% brand-new operational condition. |
| **New Take-Offs** | `new-take-offs` | `OEM Surplus` | Unridden, zero-mile components and wheels removed from brand-new showroom builds. |
| **Refurbished** | `refurbished` | `Restored` | Fully overhauled bicycles equipped with fresh consumables, new cables, and serviced bearings. |
| **Clearance** | `clearance` | `Up to 40% Off`| End-of-season inventory clearance and final unit markdowns. |

---

## 4. Rental Fleet Items

Found under `/rental`. Source file: [`rentalBikes.ts`](file:///c:/Users/HP/Desktop/pro-bikers/src/data/rentalBikes.ts).

| Rental Category | ID | Typical Rate | Best Suited For | Key Specifications |
| :--- | :--- | :--- | :--- | :--- |
| **Hybrid Cycle Rental** | `hybrid-cycle` | ₹400 / day | City commutes, leisure weekend rides, and casual fitness | Lightweight alloy frame, upright geometry, Shimano multi-speed drivetrain, puncture-resistant tyres, helmet/lock included. |
| **Road Bike Rental** | `road-bike` | ₹600 / day | Long distance endurance, fast group rides, and event prep | Aerodynamic performance geometry, drop handlebars, Shimano road groupset, high-speed 700c tyres. |

---

## 5. Workshop & Servicing Packages (Bookable Services)

Found under `/servicing` and `/services`. Source file: [`BikeServicing.tsx`](file:///c:/Users/HP/Desktop/pro-bikers/src/pages/BikeServicing.tsx).

### 5.1 Hybrid / MTB Bikes
* **Safety Check (₹500)**: Safety inspection, brake inspection, gear check, bolt torque check, tyre pressure calibration, lube touch-up.
* **Performance Tune (₹1,000)**: Wash and degreasing, deep cassette/chain/crank clean, precision gear tuning, brake adjustment, frame polish, headset & BB inspection.
* **Complete Overhaul (₹2,500)**: Complete teardown to bare frame, bearing service, complete rebuild, ultra-deep component clean, and tune.

### 5.2 Road Bikes
* **Safety Check (₹500)**: Road safety verification, brake pad & cable check, derailleur alignment check, bolt torquing.
* **Performance Tune (₹1,200)**: Full drivetrain degreasing, ultrasonic chain/cassette treatment, derailleur indexing, brake bleeds/adjustment, frame polish.
* **Complete Overhaul (₹3,000)**: Full strip-down, bottom bracket overhaul, hub bearing service, cable & housing replacement, precision recalibration.

---

## 6. Summary Directory of Platform URLs & Filters

| Section | Route URL | Query Filter Examples |
| :--- | :--- | :--- |
| **All Bikes** | `/shop` | `/shop/race-road`, `/shop/gravel`, `/shop/mtb`, `/shop/city-fitness`, `/shop/pre-owned` |
| **Components** | `/components` | `/components?category=groupsets`, `/components?category=brakes&type=hydraulic` |
| **Apparels** | `/apparels` | `/apparels?category=jerseys`, `/apparels?category=bib-shorts`, `/apparels?category=shoes` |
| **Accessories** | `/accessories` | `/accessories?category=helmets`, `/accessories?category=lights`, `/accessories?category=tools` |
| **Sales & Deals** | `/sales` | `/sales?category=demo-display`, `/sales?category=pre-loved`, `/sales?category=clearance` |
| **Rentals** | `/rental` | `/rental` |
| **Service Booking** | `/servicing` | `/servicing` |
| **Brand Galleries** | `/brand/:brandSlug` | `/brand/trek`, `/brand/scott`, `/brand/lapierre` |
