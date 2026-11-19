# send-notifications Edge Function

See `docs/orchestration/phase-05-contract.md` ("Edge Function" and "v2") for the function's behaviour. This
file only documents the Phase 9 (P9-13) dependency-import change and the deploy-time lockfile it implies.

## Import

`index.ts` imports `@supabase/supabase-js` via the `npm:` specifier (Deno's npm compatibility layer), not
`https://esm.sh/...`. `esm.sh` resolves the package's transitive dependencies itself, at fetch time, with no
lockfile and no integrity check committed to this repository; `npm:` is resolved and integrity-checked by Deno
against the npm registry the same way `package-lock.json` pins the web app's dependencies.

## `deno.lock`

There is deliberately **no `deno.lock` committed to this repository**. Supabase Edge Functions are deployed
with the Supabase CLI, which manages the Deno dependency cache and lockfile for the function at deploy time:

```sh
supabase functions deploy send-notifications --no-verify-jwt
```

The first deploy (or the first deploy after this import was changed) resolves `npm:@supabase/supabase-js@2.97.0`
and its transitive dependencies and may write/update a `deno.lock` in the function's own deploy context. If the
project ever needs a *committed, reviewable* lockfile instead of relying on the CLI's own cache:

```sh
deno cache --lock=supabase/functions/send-notifications/deno.lock --lock-write supabase/functions/send-notifications/index.ts
supabase functions deploy send-notifications --no-verify-jwt --import-map supabase/functions/send-notifications/deno.json
```

(`--import-map` is only needed if an import map is introduced later; today the function has none.) Until the
owner decides to commit a `deno.lock`, redeploying after any dependency version bump re-resolves the npm
package graph, which is the same trust model Deno's `npm:` specifiers use everywhere else in the Supabase
ecosystem.
