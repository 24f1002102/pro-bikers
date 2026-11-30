import { createClient } from "@supabase/supabase-js";
import fs from "fs";

const envText = fs.readFileSync(".env", "utf8");
const env = {};
for (const line of envText.split("\n")) {
  const match = line.match(/^\s*([\w.-]+)\s*=\s*(.*)?\s*$/);
  if (match) {
    let val = match[2] || "";
    if (val.startsWith('"') && val.endsWith('"')) val = val.slice(1, -1);
    if (val.startsWith("'") && val.endsWith("'")) val = val.slice(1, -1);
    env[match[1]] = val.trim();
  }
}

const url = env.SUPABASE_URL || env.VITE_SUPABASE_URL;
const key = env.SUPABASE_SECRET_KEY || env.VITE_SUPABASE_ANON_KEY;

console.log("Checking live Supabase project:", url);

const supabase = createClient(url, key, {
  auth: { persistSession: false }
});

async function run() {
  const report = {};

  // Check tables
  const tables = [
    "user_roles",
    "orders",
    "order_items",
    "order_status_history",
    "stock_movements",
    "notification_outbox",
    "service_requests",
    "service_status_history",
    "service_estimates",
    "event_registrations",
    "app_settings",
    "db_products",
    "product_reviews"
  ];

  report.tables = {};
  for (const table of tables) {
    try {
      const { data, error, count } = await supabase
        .from(table)
        .select("*", { count: "exact", head: true });
      if (error) {
        report.tables[table] = { exists: false, error: error.message };
      } else {
        report.tables[table] = { exists: true, rowCount: count };
      }
    } catch (e) {
      report.tables[table] = { exists: false, error: e.message };
    }
  }

  // Check columns on orders for Phase 10 (Razorpay)
  try {
    const { data, error } = await supabase
      .from("orders")
      .select("id, payment_method, payment_status, razorpay_order_id, razorpay_payment_id")
      .limit(1);
    report.phase10_razorpay_columns = { exists: !error, error: error?.message };
  } catch (e) {
    report.phase10_razorpay_columns = { exists: false, error: e.message };
  }

  // Check RPCs
  const rpcProbes = [
    { name: "is_admin", args: {} },
    {
      name: "create_order",
      args: {
        p_items: [],
        p_customer: { name: "Probe", phone: "9999999999", email: "probe@example.com" },
        p_payment_method: "cod",
        p_idempotency_key: "00000000-0000-0000-0000-000000000000",
        p_expected_total: 0
      }
    },
    { name: "claim_notifications", args: { p_batch_size: 1 } },
    {
      name: "admin_adjust_stock",
      args: {
        p_product_id: "00000000-0000-0000-0000-000000000000",
        p_variant_key: null,
        p_delta: 0,
        p_reason: "probe"
      }
    },
    {
      name: "admin_set_dispatch",
      args: {
        p_order_id: "00000000-0000-0000-0000-000000000000",
        p_tracking_number: "TEST",
        p_courier: "TEST"
      }
    },
    {
      name: "razorpay_attach_order",
      args: {
        p_order_id: "00000000-0000-0000-0000-000000000000",
        p_razorpay_order_id: "order_probe_123"
      }
    },
    {
      name: "razorpay_mark_paid",
      args: {
        p_razorpay_order_id: "order_probe_123",
        p_razorpay_payment_id: "pay_probe_123",
        p_razorpay_signature: "sig_probe_123"
      }
    }
  ];
  report.rpcs = {};
  for (const probe of rpcProbes) {
    try {
      const { data, error } = await supabase.rpc(probe.name, probe.args);
      if (error && (error.message.includes("Could not find the function") || error.code === "PGRST202")) {
        report.rpcs[probe.name] = { exists: false, error: error.message };
      } else {
        report.rpcs[probe.name] = {
          exists: true,
          status: error ? error.message : "success (return value received)"
        };
      }
    } catch (e) {
      if (e.message.includes("Could not find the function")) {
        report.rpcs[probe.name] = { exists: false, error: e.message };
      } else {
        report.rpcs[probe.name] = { exists: true, error: e.message };
      }
    }
  }

  // Check Edge Functions endpoints
  report.edge_functions = {};
  const funcs = ["send-notifications", "razorpay-create-order", "razorpay-verify-payment", "razorpay-webhook"];
  for (const fn of funcs) {
    try {
      const res = await fetch(`${url}/functions/v1/${fn}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" }
      });
      report.edge_functions[fn] = {
        httpStatus: res.status,
        deployed: res.status !== 404
      };
    } catch (e) {
      report.edge_functions[fn] = { error: e.message, deployed: false };
    }
  }

  // Check Live Vercel Frontend
  try {
    const vRes = await fetch("https://pro-bikers.vercel.app");
    report.vercel_live = {
      httpStatus: vRes.status,
      ok: vRes.ok
    };
  } catch (e) {
    report.vercel_live = { error: e.message };
  }

  console.log("\n=== VERIFICATION RESULTS ===");
  console.log(JSON.stringify(report, null, 2));
}

run();
