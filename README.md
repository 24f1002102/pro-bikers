# ProBikers (Pro Riders Hub)

E-commerce storefront, workshop servicing, rental, and community platform for **Pro-Bikers** (Chennai cycling store).

Built with React, TypeScript, Vite, Tailwind CSS, shadcn/ui, `@google/model-viewer`, and Supabase (PostgreSQL, Auth, Storage, and Edge Functions).

> For complete migration notes, environment setup, service dependencies, and current project status, see [HANDOVER.md](./HANDOVER.md) and [ARCHITECTURE.md](./ARCHITECTURE.md).

## Tech Stack

- **Frontend:** React 18, TypeScript, Vite (SWC), React Router DOM 6, TanStack React Query
- **UI & Motion:** Tailwind CSS, shadcn/ui (Radix UI), Framer Motion, GSAP, Recharts, Sonner
- **3D Product Viewer:** `@google/model-viewer` (22 bicycle `.glb` models in `public/models/`)
- **Backend & Database:** Supabase (`@supabase/supabase-js` v2, PostgreSQL, Auth, Storage, pg_cron/Vault, Edge Functions)
- **Payments:** Razorpay Checkout + Supabase Edge Functions (`razorpay-*`)
- **Email:** Resend via Supabase `notification_outbox` + `send-notifications` / `resend-webhook` Edge Functions
- **Testing:** Vitest (unit + PGlite SQL tests) and Puppeteer E2E suites (`tests/e2e/`)
- **Hosting:** Vercel (`vercel.json` with SPA rewrites and strict `Content-Security-Policy`)

## Getting Started

### Prerequisites

- Node.js 18+ and npm
- A Supabase project configured with the database SQL scripts in `supabase/sql/`

### Installation

```sh
git clone https://github.com/24f1002102/pro-bikers.git
cd pro-bikers
npm install
```

### Environment Variables

Create `.env` in the repository root (see `.env.example` — never commit `.env`):

```env
VITE_SUPABASE_URL=https://<your-project-ref>.supabase.co
VITE_SUPABASE_ANON_KEY=<your-supabase-anon-key>
# Optional alternative supported by src/lib/supabase.ts:
# VITE_SUPABASE_PUBLISHABLE_KEY=<your-supabase-publishable-key>
```

Edge Function secrets (for `send-notifications`, `resend-webhook`, and `razorpay-*`) are configured separately in Supabase Edge Function Secrets — see `supabase/functions/send-notifications/.env.example` and `HANDOVER.md`.

### Commands

```sh
# Start local development server (http://localhost:8080)
npm run dev

# Run unit and SQL (PGlite) test suite
npm test

# Type-check TypeScript
npx tsc -p tsconfig.app.json --noEmit

# Lint codebase
npm run lint

# Build for production
npm run build

# Preview production build
npm run preview
```

## Key Documentation

- [HANDOVER.md](./HANDOVER.md) — Technical handover, setup checklist, integrations, and status
- [ARCHITECTURE.md](./ARCHITECTURE.md) — Application structure, routes, and provider tree
- [docs/PRODUCTION_GO_LIVE.md](./docs/PRODUCTION_GO_LIVE.md) — Production database, auth, email, and Vercel rollout runbook
- [docs/deployment/](./docs/deployment/) — Razorpay, Resend, and deployment guides
