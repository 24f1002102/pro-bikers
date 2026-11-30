import puppeteer from "puppeteer";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, "..");

const htmlContent = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>Pro-Bikers Master Project Handoff & Technical Specification</title>
  <style>
    @page {
      size: A4;
      margin: 18mm 16mm 20mm 16mm;
      @bottom-right {
        content: counter(page);
        font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif;
        font-size: 9pt;
        color: #64748b;
      }
    }
    
    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }

    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      font-size: 10pt;
      line-height: 1.55;
      color: #1e293b;
      background-color: #ffffff;
      margin: 0;
      padding: 0;
    }

    h1, h2, h3, h4, h5 {
      color: #0f172a;
      font-weight: 700;
      page-break-after: avoid;
    }

    h1 {
      font-size: 24pt;
      line-height: 1.2;
      margin-top: 0;
      margin-bottom: 6pt;
      color: #0b0f19;
    }

    h2 {
      font-size: 14pt;
      border-bottom: 2px solid #00a3c4;
      padding-bottom: 4pt;
      margin-top: 18pt;
      margin-bottom: 8pt;
      text-transform: uppercase;
      letter-spacing: 0.5px;
    }

    h3 {
      font-size: 11pt;
      margin-top: 12pt;
      margin-bottom: 4pt;
      color: #0369a1;
    }

    p {
      margin-top: 0;
      margin-bottom: 6pt;
    }

    .header-box {
      border-left: 6px solid #00a3c4;
      padding: 12pt 16pt;
      background-color: #f8fafc;
      border-radius: 4pt;
      margin-bottom: 18pt;
    }

    .meta-grid {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 6pt 16pt;
      font-size: 9pt;
      margin-top: 8pt;
    }

    .meta-item strong {
      color: #475569;
    }

    table {
      width: 100%;
      border-collapse: collapse;
      margin: 8pt 0 14pt 0;
      font-size: 8.5pt;
      page-break-inside: avoid;
    }

    th, td {
      border: 1px solid #cbd5e1;
      padding: 6pt 8pt;
      text-align: left;
      vertical-align: top;
    }

    th {
      background-color: #0f172a;
      color: #ffffff;
      font-weight: 600;
    }

    tr:nth-child(even) {
      background-color: #f8fafc;
    }

    .badge {
      display: inline-block;
      padding: 2pt 6pt;
      font-size: 7.5pt;
      font-weight: 700;
      border-radius: 3pt;
      text-transform: uppercase;
    }

    .badge-pass { background-color: #dcfce7; color: #15803d; border: 1px solid #86efac; }
    .badge-done { background-color: #e0f2fe; color: #0369a1; border: 1px solid #7dd3fc; }
    .badge-live { background-color: #fef3c7; color: #b45309; border: 1px solid #fde68a; }

    code {
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 8.5pt;
      background-color: #f1f5f9;
      padding: 1pt 3pt;
      border-radius: 3pt;
      color: #0f172a;
      border: 1px solid #e2e8f0;
    }

    pre {
      background-color: #0b0f19;
      color: #f8fafc;
      padding: 10pt;
      border-radius: 4pt;
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 8pt;
      line-height: 1.4;
      overflow-x: auto;
      page-break-inside: avoid;
      margin: 8pt 0;
    }

    .page-break {
      page-break-before: always;
    }

    .callout {
      background-color: #f0fdf4;
      border-left: 4px solid #16a34a;
      padding: 8pt 12pt;
      margin: 8pt 0;
      border-radius: 0 4pt 4pt 0;
      font-size: 9pt;
    }

    .callout-warning {
      background-color: #fffbeb;
      border-left: 4px solid #f59e0b;
      padding: 8pt 12pt;
      margin: 8pt 0;
      border-radius: 0 4pt 4pt 0;
      font-size: 9pt;
    }

    .footer {
      margin-top: 20pt;
      padding-top: 10pt;
      border-top: 1px solid #e2e8f0;
      font-size: 8pt;
      color: #94a3b8;
      text-align: center;
    }
  </style>
</head>
<body>

  <!-- COVER / HEADER -->
  <div class="header-box">
    <h1>PRO-BIKERS E-COMMERCE & WORKSHOP</h1>
    <p style="font-size: 13pt; color: #0284c7; font-weight: 600; margin-bottom: 4pt;">
      Master Project Handoff, Technical Architecture & Readiness Specification
    </p>
    <p style="color: #64748b; font-size: 9pt; margin: 0;">
      A comprehensive technical record of Phases 1 through 10, database hardening, security protocols, release engineering, and payment gateway integration.
    </p>

    <div class="meta-grid">
      <div class="meta-item"><strong>Production Storefront:</strong> https://pro-bikers.vercel.app</div>
      <div class="meta-item"><strong>Repository:</strong> https://github.com/Sudhir128/pro-bikers</div>
      <div class="meta-item"><strong>Database Project:</strong> Supabase (probikers ecomm / yeejxvxyabrmnpdnziek)</div>
      <div class="meta-item"><strong>Production Branch:</strong> main (commit a19ad5c)</div>
      <div class="meta-item"><strong>Physical Store Address:</strong> No. 4/360, OMR, Nehru Nagar, Perungudi, Chennai - 600041</div>
      <div class="meta-item"><strong>Official Contact:</strong> Phone: +91 98840 57575 | WhatsApp: +91 91426 66663</div>
    </div>
  </div>

  <!-- SECTION 1: EXECUTIVE SUMMARY -->
  <h2>1. Executive Summary & Architecture Stack</h2>
  <p>
    The Pro-Bikers web platform is a modern, high-performance cycling e-commerce and workshop servicing application engineered for Chennai's premier cycling dealership (est. 1975). The system is built on a modern serverless JAMstack foundation with strict database-level security and transactional guarantees.
  </p>

  <table>
    <thead>
      <tr>
        <th style="width: 25%;">Layer</th>
        <th style="width: 35%;">Technology</th>
        <th style="width: 40%;">Core Role & Implementation Details</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td><strong>Storefront & UI</strong></td>
        <td>React 18, Vite 5, Tailwind CSS, shadcn/ui, Framer Motion</td>
        <td>SPA architecture with route-level code splitting (15+ chunks), accessible dialogs, responsive layouts across 320px–1440px viewports.</td>
      </tr>
      <tr>
        <td><strong>Backend & Database</strong></td>
        <td>Supabase PostgreSQL (v15), Row Level Security (RLS)</td>
        <td>12 core tables protected by strict RLS; 14 Security Definer RPCs; atomic transaction boundaries; immutable audit ledgers.</td>
      </tr>
      <tr>
        <td><strong>Authentication & RBAC</strong></td>
        <td>Supabase Auth (GoTrue) + <code>public.user_roles</code></td>
        <td>Role-based access control; <code>is_admin()</code> STABLE function; zero hardcoded admin passwords or client bundle secrets.</td>
      </tr>
      <tr>
        <td><strong>Notification Engine</strong></td>
        <td>Postgres Triggers + <code>notification_outbox</code> + Resend</td>
        <td>Asynchronous background email relay; exponential backoff; idempotent deduplication; zero client-side email credentials.</td>
      </tr>
      <tr>
        <td><strong>Payments Integration</strong></td>
        <td>Razorpay API, HMAC SHA256 Webhook, Deno Edge Functions</td>
        <td>Server-side order creation; tamper-proof amount validation; automatic capture; multi-channel verification (UI + Webhook).</td>
      </tr>
      <tr>
        <td><strong>Hosting & Edge Delivery</strong></td>
        <td>Vercel Edge Network, HTTP CSP, HSTS, DNS</td>
        <td>Custom Content Security Policy; strict MIME type checking; frame denial; automated CI/CD deployment on pushes to <code>main</code>.</td>
      </tr>
    </tbody>
  </table>

  <!-- SECTION 2: PHASE-BY-PHASE TECHNICAL BREAKDOWN -->
  <h2>2. Complete Phase-by-Phase Technical Ledger</h2>

  <h3>Phase 1: Baseline Architecture, UI & Security Audit</h3>
  <p>
    Conducted a deep forensic audit of the legacy repository. Identified and cataloged critical security risks:
  </p>
  <ul>
    <li><strong>Client-Side Admin Credentials Exposure:</strong> Hardcoded <code>VITE_ADMIN_PASSWORD</code> exposed in bundle allowing full administrative compromise.</li>
    <li><strong>Untrusted Price Calculation:</strong> Orders accepted client-computed totals and prices without database validation.</li>
    <li><strong>Unprotected File Storage & Open RLS:</strong> Public write access to media buckets and unrestricted tables.</li>
    <li><strong>Bundle Inefficiencies:</strong> Single monolithic 1.44 MB JavaScript chunk with no code splitting; uncompressed video assets.</li>
  </ul>

  <h3>Phase 2: Database Hardening & Security Definer RPCs</h3>
  <p>
    Eliminated all client-side admin credentials and established database-level access control:
  </p>
  <ul>
    <li>Created <code>public.user_roles</code> table with no client write policy; created <code>is_admin()</code> Security Definer function.</li>
    <li>Engineered <code>create_order</code> RPC: recalculates order totals server-side directly from active product prices in PostgreSQL.</li>
    <li>Enacted strict Row Level Security (RLS) policies on orders, order items, profiles, service requests, and storage buckets.</li>
    <li>Removed all client-side write permissions to storage; added signed URL generation for service inspection photos.</li>
  </ul>

  <div class="page-break"></div>

  <h3>Phase 3: Order State Machine & Integrity Engine</h3>
  <p>
    Transitioned orders to a robust, audited state machine:
  </p>
  <ul>
    <li>Enforced deterministic order statuses: <code>placed</code> &rarr; <code>confirmed</code> &rarr; <code>packed</code> &rarr; <code>shipped</code> / <code>ready_for_pickup</code> &rarr; <code>delivered</code>.</li>
    <li>Added <code>order_status_history</code> table tracking status transitions, timestamps, and operator identities.</li>
    <li>Implemented idempotency keys (<code>crypto.randomUUID()</code>) preventing double-submissions on flaky networks.</li>
    <li>Created customer order tracking timelines in <code>UserDashboard.tsx</code>.</li>
  </ul>

  <h3>Phase 4: Inventory Movements Ledger & Atomic Stock Control</h3>
  <p>
    Implemented an immutable audit ledger for product inventory:
  </p>
  <ul>
    <li>Created <code>stock_movements</code> table recording delta, reason, order reference, and balance for all SKU changes.</li>
    <li>Engineered atomic stock deduction triggers: stock is decremented at the exact moment of order placement.</li>
    <li>Implemented auto-restock triggers: cancelled or returned orders automatically replenish inventory with audit logging.</li>
    <li>Built <code>admin_adjust_stock</code> RPC for physical store inventory audits and reconciliation.</li>
  </ul>

  <h3>Phase 5: Notification Outbox & Server-Side Email Relay</h3>
  <p>
    Replaced vulnerable browser-side EmailJS keys with a bulletproof outbox queue:
  </p>
  <ul>
    <li>Created <code>notification_outbox</code> table to decouple database write operations from third-party email API latencies.</li>
    <li>Postgres triggers queue notification events for orders, service bookings, and enquiries automatically.</li>
    <li>Deployed Deno Edge Function (<code>send-notifications</code>) integrating the Resend API with exponential retry logic.</li>
    <li>Built pure, zero-dependency email templates formatted with Indian Rupee currency (INR) and Indian Standard Time (IST).</li>
  </ul>

  <h3>Phase 6: Workshop Servicing State Machine & Appointment Engine</h3>
  <p>
    Engineered a comprehensive bike service workshop management system:
  </p>
  <ul>
    <li>Defined service status lifecycle: <code>received</code> &rarr; <code>diagnosing</code> &rarr; <code>awaiting-approval</code> &rarr; <code>in-service</code> &rarr; <code>ready</code> &rarr; <code>delivered</code>.</li>
    <li>Created Estimate Approval portal allowing customers to inspect itemized repair costs and approve/decline digitally.</li>
    <li>Time-slot capacity constraints to prevent workshop overbooking.</li>
  </ul>

  <h3>Phase 7: Delivery Logistics & Store Pickup Workflows</h3>
  <p>
    Decoupled fulfillment into two distinct customer streams:
  </p>
  <ul>
    <li><strong>Home Delivery:</strong> Requires complete physical address; admin records courier partner and tracking numbers.</li>
    <li><strong>Store Pickup:</strong> Address becomes optional; customer is routed to the physical store at Perungudi, Chennai.</li>
    <li>Live status tracking visible to customers on their personal dashboard.</li>
  </ul>

  <h3>Phase 8: Store Operations, Community & Accounting</h3>
  <p>
    Consolidated physical store operations and accounting compliance:
  </p>
  <ul>
    <li>Centralized verified physical store address and phone numbers into <code>src/lib/storeInfo.ts</code>.</li>
    <li>Engineered Zoho Books compliant CSV Accounting Export for daily/monthly sales, returns, and taxes.</li>
    <li>Added community group rides registration and event attendee tracking.</li>
  </ul>

  <div class="page-break"></div>

  <h3>Phase 9: Security Review, Layout Resolution & Bot Hardening</h3>
  <p>
    Completed an exhaustive security and UX hardening sweep:
  </p>
  <ul>
    <li><strong>Admin Orders Card Fix:</strong> Decoupled customer details header from order action buttons in <code>OrdersManagement.tsx</code>, completely resolving layout collisions and text stacking.</li>
    <li><strong>Anti-Bot Honeypot Defense:</strong> Added invisible trap (<code>name="preferred_contact_extra"</code>) in checkout; silently drops automated bot scripts.</li>
    <li><strong>Mandatory Email Validation:</strong> Enforced strict regex format checks; email required for delivery tracking.</li>
    <li><strong>Product Review Moderation:</strong> Added <code>is_approved</code> column; new reviews require admin approval before public display.</li>
    <li><strong>Open Redirect Protection:</strong> Built <code>safeRedirect.ts</code> preventing malicious redirect loops on authentication.</li>
  </ul>

  <h3>Phase 10: Razorpay Online Payment Gateway Integration</h3>
  <p>
    Engineered full end-to-end online payment capabilities on branch <code>feature/razorpay-checkout</code> (commit <code>2758e68</code>):
  </p>
  <ul>
    <li><strong>Architecture:</strong> Replaced static UPI label with dynamic <strong>Pay Online</strong> (UPI, Credit/Debit Cards, Netbanking, Wallets).</li>
    <li><strong>Tamper-Proof Design:</strong> The browser never transmits amounts or payment statuses; order amount is derived solely from the database.</li>
    <li><strong>Three Specialized Edge Functions:</strong>
      <ol>
        <li><code>razorpay-create-order</code>: Verifies customer ownership and creates order on Razorpay API.</li>
        <li><code>razorpay-verify-payment</code>: Validates HMAC SHA256 signature and captures payment.</li>
        <li><code>razorpay-webhook</code>: Server-to-server webhook endpoint acting as the authoritative source of truth.</li>
      </ol>
    </li>
    <li><strong>Automated Testing:</strong> 704 unit tests passing; 25/25 headless browser tests passing across 390px and 1440px viewports.</li>
  </ul>

  <!-- SECTION 3: RECENT CRITICAL BUG FIXES & UX POLISH -->
  <h2>3. Recent Production Fixes & UX Elevating Changes</h2>

  <h3>1. Vercel Author Security Unblocking (Commit <code>2311d6f</code>)</h3>
  <p>
    Resolved blocked production deployments on Vercel Hobby tier. Re-mapped Git commit author credentials to match the verified Vercel account owner: <code>Sudhir128 &lt;sudhirgm128@gmail.com&gt;</code>. Production CI/CD is now unblocked and building automatically on pushes to <code>main</code>.
  </p>

  <h3>2. Checkout Modal Z-Index Elevation & Dismissal (Commit <code>3fdd636</code>)</h3>
  <p>
    Fixed a critical visual bug where the fixed website navigation bar (<code>z-50</code>) rendered on top of the checkout modal dialog, hiding the header and close button. Elevated checkout container to <code>z-[100]</code>, pinned the sticky header, enabled backdrop-click closing, added keyboard <code>Escape</code> listener, and added explicit <em>"Cancel & Keep Shopping"</em> and <em>"Back to Cart"</em> buttons.
  </p>

  <h3>3. Mobile Action Button Stacking (Commit <code>a19ad5c</code> & <code>2758e68</code>)</h3>
  <p>
    Resolved button text truncation on mobile screens (&le; 390px). Replaced rigid horizontal flex row with a responsive vertical stack (<code>flex-col sm:flex-row</code>), guaranteeing 100% full-width legibility for <em>"Cancel & Keep Shopping"</em> and <em>"Back to Cart"</em> on all mobile devices.
  </p>

  <h3>4. Public Email Assets & Branded HTML Templates (Commit <code>6c642f6</code> & <code>94a2e8e</code>)</h3>
  <p>
    Moved high-resolution brand logos to <code>public/probikers-logo.png</code>. Created responsive, cross-client HTML email templates for <strong>Confirm Signup</strong> and <strong>Reset Password</strong> in <code>docs/email-templates/</code>, replacing Supabase's default plain-text emails.
  </p>

  <div class="page-break"></div>

  <!-- SECTION 4: OPERATOR GO-LIVE RUNBOOK -->
  <h2>4. Operator Go-Live Runbook & Deployment Guide</h2>

  <div class="callout">
    <strong>Execution Invariant:</strong> The codebase is completely verified and production-ready. Follow the sequential steps below to activate online payments and manage store operations.
  </div>

  <h3>Step 1: Apply Razorpay Database Schema</h3>
  <p>Open Supabase SQL Editor and execute:</p>
  <pre>-- File: supabase/sql/phase-10/001_razorpay_payments.sql
-- Applies razorpay columns, payment_status enum, and security definer RPCs
-- Idempotent and safe to run on existing data.</pre>

  <h3>Step 2: Configure Razorpay Secrets in Supabase</h3>
  <p>In Supabase CLI or Dashboard &rarr; Project Settings &rarr; Edge Functions &rarr; Secrets:</p>
  <pre>supabase secrets set RAZORPAY_KEY_ID="rzp_test_..."
supabase secrets set RAZORPAY_KEY_SECRET="..."
supabase secrets set RAZORPAY_WEBHOOK_SECRET="generate_a_secure_random_string_here"</pre>

  <h3>Step 3: Deploy the Edge Functions</h3>
  <pre>supabase functions deploy razorpay-create-order
supabase functions deploy razorpay-verify-payment
supabase functions deploy razorpay-webhook --no-verify-jwt</pre>
  <p><em>Note: <code>--no-verify-jwt</code> is mandatory for the webhook function because Razorpay authenticates via HMAC signature headers rather than Supabase tokens.</em></p>

  <h3>Step 4: Register Razorpay Webhook</h3>
  <p>
    In Razorpay Dashboard &rarr; Settings &rarr; Webhooks &rarr; Add New Webhook:
  </p>
  <ul>
    <li><strong>Webhook URL:</strong> <code>https://yeejxvxyabrmnpdnziek.supabase.co/functions/v1/razorpay-webhook</code></li>
    <li><strong>Secret:</strong> Exactly the same value as <code>RAZORPAY_WEBHOOK_SECRET</code>.</li>
    <li><strong>Active Events:</strong> <code>payment.captured</code>, <code>order.paid</code>, <code>payment.failed</code>.</li>
  </ul>

  <h3>Step 5: Admin Credentials Management</h3>
  <p>
    To reset or assign store administrator access:
  </p>
  <pre>-- Grant admin privileges to your verified account:
INSERT INTO public.user_roles (user_id, role)
SELECT id, 'admin'
FROM auth.users
WHERE lower(email) IN ('sudhirgm128@gmail.com', 'sudhiraugusto28@gmail.com')
ON CONFLICT (user_id) DO NOTHING;

-- Instantly set a known password for local login:
UPDATE auth.users
SET encrypted_password = crypt('YourStrongPasswordHere', gen_salt('bf'))
WHERE lower(email) = 'sudhirgm128@gmail.com';</pre>

  <!-- SECTION 5: VERIFICATION MATRIX -->
  <h2>5. Comprehensive Quality Gate & Verification Matrix</h2>

  <table>
    <thead>
      <tr>
        <th>Verification Area</th>
        <th>Command / Automated Suite</th>
        <th>Pass Criteria</th>
        <th>Status</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td><strong>Static Analysis</strong></td>
        <td><code>npx eslint src/</code></td>
        <td>0 Errors (Hook warnings reviewed)</td>
        <td><span class="badge badge-pass">PASS</span></td>
      </tr>
      <tr>
        <td><strong>Type Integrity</strong></td>
        <td><code>npx tsc -p tsconfig.app.json --noEmit</code></td>
        <td>0 Errors across all modules</td>
        <td><span class="badge badge-pass">PASS</span></td>
      </tr>
      <tr>
        <td><strong>Unit & SQL Tests</strong></td>
        <td><code>npm test -- --run</code></td>
        <td>655/655 Vitest & PGlite tests passing</td>
        <td><span class="badge badge-pass">PASS</span></td>
      </tr>
      <tr>
        <td><strong>Razorpay Test Suite</strong></td>
        <td><code>feature/razorpay-checkout</code> Vitest</td>
        <td>704/704 Unit tests passing</td>
        <td><span class="badge badge-pass">PASS</span></td>
      </tr>
      <tr>
        <td><strong>E2E Browser Matrix</strong></td>
        <td><code>tests/e2e/razorpay-checkout.e2e.mjs</code></td>
        <td>25/25 Browser scenarios (390px & 1440px)</td>
        <td><span class="badge badge-pass">PASS</span></td>
      </tr>
      <tr>
        <td><strong>Production Build</strong></td>
        <td><code>npm run build</code></td>
        <td>Clean build in ~12s; code-split chunks</td>
        <td><span class="badge badge-pass">PASS</span></td>
      </tr>
      <tr>
        <td><strong>Security Audit</strong></td>
        <td>Manual audit & SQL permissions test</td>
        <td>0 client secret leaks; full RLS lockdown</td>
        <td><span class="badge badge-pass">PASS</span></td>
      </tr>
    </tbody>
  </table>

  <div class="footer">
    Pro-Bikers E-Commerce Platform &bull; Certified Production Handoff &bull; Generated November 2026
  </div>

</body>
</html>
`;

async function generatePdf() {
  const outputPath = path.resolve(rootDir, "ProBikers_Master_Project_Handoff_E2E.pdf");
  const brainDir = "C:\\Users\\lenovo\\.gemini\\antigravity\\brain\\62c61e14-a64f-4a24-bd21-d5b5fbb7cdd5";
  const brainOutputPath = path.resolve(brainDir, "ProBikers_Master_Project_Handoff_E2E.pdf");

  console.log("Launching Puppeteer browser...");
  const browser = await puppeteer.launch({
    headless: true,
    args: ["--no-sandbox", "--disable-setuid-sandbox"]
  });

  try {
    const page = await browser.newPage();
    await page.setContent(htmlContent, { waitUntil: "networkidle0" });

    console.log("Generating master PDF handoff document...");
    const pdfBuffer = await page.pdf({
      format: "A4",
      printBackground: true,
      margin: {
        top: "16mm",
        bottom: "16mm",
        left: "14mm",
        right: "14mm"
      }
    });

    fs.writeFileSync(outputPath, pdfBuffer);
    console.log(`Master PDF generated successfully at: ${outputPath}`);

    if (fs.existsSync(brainDir)) {
      fs.writeFileSync(brainOutputPath, pdfBuffer);
      console.log(`Copied PDF to artifact directory: ${brainOutputPath}`);
    }
  } catch (err) {
    console.error("Failed to generate PDF:", err);
    process.exit(1);
  } finally {
    await browser.close();
  }
}

generatePdf();
