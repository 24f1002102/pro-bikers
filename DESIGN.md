---
version: 1.0.0
name: Pro-Bikers Design System
source-skills:
  - awesome-design-md/design-md/nike/DESIGN.md
  - awesome-design-md/design-md/bmw-m/DESIGN.md
description: |
  Photography-first athletic retail meets motorsport engineering discipline, tailored for Pro-Bikers Chennai (Est. 1975).
  Alternates pure showroom white (#ffffff) and studio cool-gray (#f4f6f8) product canvases with deep obsidian carbon
  (#0b0f14 / #141920) editorial bands. Heavy UPPERCASE display lockups contrast against crisp, readable body copy.
  Electric Cyan (#00a6d6) operates strictly as a machined telemetry signal (rule lines, primary button accents, active progress),
  never as blurry ambient SaaS chrome.

colors:
  canvas-light: "#ffffff"
  studio-cloud: "#f4f6f8"
  canvas-dark: "#0b0f14"
  surface-dark: "#141920"
  surface-muted: "#f8fafc"
  ink-primary: "#0b0f14"
  ink-inverse: "#ffffff"
  body-light: "#475569"
  body-dark: "#cbd5e1"
  muted-light: "#64748b"
  muted-dark: "#94a3b8"
  signal-cyan: "#00a6d6"
  signal-cyan-hover: "#0091bd"
  whatsapp-green: "#25d366"
  sale-red: "#d30005"
  hairline-light: "#e2e8f0"
  hairline-dark: "rgba(255, 255, 255, 0.12)"

typography:
  display-hero:
    fontFamily: "font-display (Barlow Condensed / Display Sans)"
    size: "clamp(2.25rem, 6vw, 4rem)"
    weight: 900
    lineHeight: 0.98
    textTransform: uppercase
  display-section:
    fontFamily: "font-display"
    size: "2.25rem–3rem"
    weight: 900
    lineHeight: 1.03
    textTransform: uppercase
  heading-card:
    fontFamily: "font-heading"
    size: "1.125rem–1.375rem"
    weight: 800
    lineHeight: 1.2
    textTransform: uppercase
  label-eyebrow:
    fontFamily: "font-heading"
    size: "0.75rem"
    weight: 800
    letterSpacing: "0.18em–0.20em"
    textTransform: uppercase
  button-label:
    fontFamily: "font-heading"
    size: "0.75rem"
    weight: 800
    letterSpacing: "0.14em"
    textTransform: uppercase
  body-md:
    fontFamily: "font-body"
    size: "0.875rem–1rem"
    weight: 400
    lineHeight: 1.55

rounded:
  card: "12px (rounded-xl)"
  button: "12px (rounded-xl)"
  badge: "9999px (rounded-full — only inline status pills and circular icons)"

spacing:
  section-vertical: "64px mobile / 96px desktop (py-16 md:py-24)"
  grid-gap: "20px–24px (gap-5 lg:gap-6)"
  hairline-cell-gap: "1px (gap-px bg-slate-200 | bg-white/12)"
---

# DESIGN.md — Pro-Bikers Chennai

## 1. Visual Theme & Atmosphere
Pro-Bikers unites **Nike's studio photography clarity** (`soft-cloud #f4f6f8` bicycle stages, single accent restraint, flat elevation) with **BMW M's machined engineering authority** (`#0b0f14` obsidian carbon bands, 1px hairline grids, heavy uppercase headings paired with clean functional body prose).
Every surface prioritizes **real machines, real Perungudi showroom photography, real Chennai buyers, and 1975–2026 Balaji Cycles heritage**.

## 2. Color & Surface Alternation Cadence
No two consecutive landing bands share the same tone, eliminating visual mud:
1. `HomeHero`: Deep Obsidian `#0b0f14` full-bleed motion video + white/cyan lockup
2. `ShopByCategory` (Disciplines 3x2): Pure White `#ffffff` canvas + `#f4f6f8` studio bicycle stages
3. `FeaturedGear`: Crisp Slate `#f8fafc` + white studio catalog cards
4. `RideJourney` (Est. 1975 Story): Pure White `#ffffff` pinned editorial stage (`overflow-hidden isolate`, `refreshPriority: 10`)
5. `LegacyShowcase`:
   - Heritage / Leaders / KPIs (`#legacy`, `#owner`, `#stats`): Crisp Slate `#f8fafc`
   - Real Showroom Buyers (`#customers`): Deep Obsidian `#0b0f14`
   - Global Dealer Honors & Certified Crew (`#achievements`, `#team`): Crisp Slate `#f8fafc` / White `#ffffff` hairline cards
6. `FeaturedBrands`: White `#ffffff` (`border-y border-slate-200`, `overflow-hidden isolate`, `refreshPriority: 1` — transitions cleanly via dark pass without colliding with any upstream section)
7. `UpcomingRides`: Dark `#0b0f14` hairline community cards
8. `WhyChoose`: Slate `#f8fafc` with `gap-px` architectural hairline 4-column SVG grid
9. `StoreShowcaseSection`: Obsidian `#0b0f14` showroom card + 4-cell hairline telemetry ledger
10. `CustomerTestimonials`: White `#ffffff` flat editorial quote grid

## 3. Unified Component & CTA Vocabulary
- **Single Button Shape (`rounded-xl`, `h-12`)**:
  - Primary on Dark: white `#ffffff` fill, obsidian `#0b0f14` ink, left `h-3.5 w-1` cyan `#00a6d6` telemetry bar, hover transitions to `#00a6d6` cyan fill.
  - Primary / Secondary on Light: `#0b0f14` solid or `border-slate-300` white hairline, transitioning to `#0b0f14` or `#00a6d6`.
  - **Zero trailing arrow clutter** (`→` / `↗` omitted across landing CTAs so actions stay machined and scannable).
- **WhatsApp Identity**: Strictly `<WhatsAppIcon />` (`#25D366` when featured cleanly) across header, footer, store telemetry bar, checkout, servicing, rentals, product enquiry, and admin tables.
- **Photography & Framing Rules**:
  - Bicycle PNGs render full-profile inside `#f4f6f8` studio boxes with zero obstructing corner badges over silhouettes.
  - Archival portrait/newspaper photos render inside proportional matte frames cleanly fitted (`aspect-[4/3]` / `#f8f7f3` paper / dark caption footers below images — never obscuring faces/feet with floating pills).
  - Real photography appears **at most once** across all sections of `/`.

## 4. ScrollTrigger & Stacking Guardrails
- Every GSAP-pinned `<section>` MUST carry `relative overflow-hidden isolate` so animated backdrops and SVG layers never bleed outside section bounds.
- Pinned triggers MUST preserve strictly descending `refreshPriority` matching document order (`RideJourney`: `10`, `FeaturedBrands`: `1`) and avoid sitting immediately adjacent without a separating band.

## 5. Do's & Don'ts
- **DO** separate cells using `gap-px bg-slate-200` / `bg-white/10` hairline grids for specs, KPIs, telemetry bars, and workshop pillars.
- **DO** use `#00a6d6` solely for eyebrow lines, headline emphasis words, active progress bars, and primary button telemetry accents.
- **DON'T** add ambient `blur-3xl` glow blobs behind sections or heavy drop shadows (`shadow-xl` / `shadow-[0_20px_50px...]`) on standard cards.
- **DON'T** overlap text badges over human subjects or bicycle wheels/frames.
- **DON'T** duplicate real photos or mix pill-shaped (`rounded-full`) and boxed (`rounded-xl`) CTA buttons in the same fold.
