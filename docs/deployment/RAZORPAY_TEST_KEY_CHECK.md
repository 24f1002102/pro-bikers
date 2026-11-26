# Razorpay test-key check (owner-run, read-only)

Sprint 2026-11-26, owner decision **OD-2**: the sprint finishes in **Razorpay TEST MODE**. This procedure proves that
the key deployed in the Supabase Edge Function secrets is a **`rzp_test_`** key. It does not print, log or store any
key value.

**Owner only. No agent or session runs it.** It makes **no orders, payments, refunds or secret changes**, and it does
not touch the database. It contains no step towards live mode.

## What it checks, and how

`razorpay-reconcile` (from the sprint branch) answers a small **probe**. The probe authenticates with the existing
`CRON_SECRET`, sent in its own header `x-probe-auth`. It never uses the `Authorization` header, so a reconcile deployed
*before* the probe existed answers `401` and does nothing.

| Probe | What the function does | Reply (the only fields that exist) |
|---|---|---|
| `config` | Resolves its own secrets with the same code every payment uses (`resolveRazorpayConfig`). **No Razorpay call.** | `ok`, `mode` (`test` = `RAZORPAY_MODE` unset/`test`), `key_mode` (`test`/`live`, read from the key id's prefix), or `error` (a code such as `live_key_in_test_mode`, `missing_razorpay_keys`) |
| `api` | Same, plus **one read-only** `GET /v1/payments?count=1` with the deployed key, and the response is thrown away | adds `api`: `ok` / `auth_failed` / `error`, and `http_status` |

The server-side refusal of live keys stays as it is. In test mode a `rzp_live_` key is refused everywhere
(`payments_not_configured`), and the probe reports it as `error: live_key_in_test_mode`. The reply never contains a
key, a secret, any part of a key id beyond `test`/`live`, or Razorpay data. A unit test asserts this
(`src/test/razorpay/sprintFixes.test.ts`, `entry.test.ts`).

## Prerequisites

1. `razorpay-reconcile` is deployed **from the integrated sprint branch** (the version with the probe):
   `supabase functions deploy razorpay-reconcile --no-verify-jwt`
2. You know the `CRON_SECRET` value (Edge Function secret; the same value is in Vault as `cron_secret`).
3. Node.js 18 or newer on your machine.

## Run it (your own terminal)

Enter the secret **without echoing it** and keep it out of your shell history.

PowerShell:

```powershell
$env:PROBIKERS_FUNCTIONS_URL = "https://<project-ref>.supabase.co/functions/v1"
$env:CRON_SECRET = [System.Net.NetworkCredential]::new("", (Read-Host -AsSecureString "CRON_SECRET")).Password
node docs/deployment/razorpay-test-key-check.mjs          # config only (no Razorpay call)
node docs/deployment/razorpay-test-key-check.mjs --api    # also proves the key authenticates (one read-only GET)
Remove-Item Env:CRON_SECRET
```

bash:

```sh
export PROBIKERS_FUNCTIONS_URL="https://<project-ref>.supabase.co/functions/v1"
read -rs CRON_SECRET && export CRON_SECRET
node docs/deployment/razorpay-test-key-check.mjs --api
unset CRON_SECRET
```

The script prints only the allowlisted reply fields, then a verdict line. For example:

```
{"probe":"config","ok":true,"mode":"test","key_mode":"test"}
{"probe":"api","ok":true,"mode":"test","key_mode":"test","api":"ok"}
RESULT: TEST MODE CONFIRMED
```

Exit code `0` = confirmed, `1` = not confirmed.

## Reading the result

| Output | Meaning | Action |
|---|---|---|
| `mode:"test", key_mode:"test"` (+ `api:"ok"`) | The deployed key is a test key and it works | Done |
| `error:"live_key_in_test_mode"` | A **live** key is in the secrets. The functions already refuse it, so no money can move | Replace both `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` with the **test** pair from the Razorpay Dashboard (Test Mode → API Keys). Re-run |
| `error:"missing_razorpay_keys"` / `invalid_razorpay_key_id` / `invalid_razorpay_key_secret` | Secrets missing or malformed | Re-enter the test key pair. Re-run |
| `error:"invalid_razorpay_mode"` or `mode:"live"` | `RAZORPAY_MODE` is set to something other than `test` | Unset `RAZORPAY_MODE` (the default is test). Re-run |
| `api:"auth_failed"`, `http_status:401` | The key id and secret do not belong together, or the key was regenerated | Re-enter the current test pair. Re-run |
| `api:"error"` | Razorpay was unreachable, or another HTTP error (see `http_status`) | Re-run later |
| `unauthorized: …` | Wrong `CRON_SECRET`, **or** reconcile is older than the probe | Check the secret. Deploy reconcile from the sprint branch |

## Without the script

The same check with curl (secret from the environment variable; the reply has no secret in it):

```sh
curl -s -X POST "$PROBIKERS_FUNCTIONS_URL/razorpay-reconcile" \
  -H "x-probe-auth: $CRON_SECRET" -H "content-type: application/json" -d '{"probe":"config"}'
```
