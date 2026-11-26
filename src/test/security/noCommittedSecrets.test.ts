// @vitest-environment node
/**
 * Guard: no real payment/email/database credential and no .env file is tracked by git. Runs over
 * `git ls-files`, so it checks exactly what would be pushed. A failure names the file and the pattern
 * only, never the matched value. Patterns are built from parts so this file never matches itself.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";

function trackedFiles(): string[] | null {
  try {
    return execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" }).split("\0").filter(Boolean);
  } catch {
    return null; // not a git checkout (e.g. an exported tarball): nothing to check
  }
}
const tracked = trackedFiles();

const SECRET_NAMES = ["RAZORPAY_KEY_SECRET", "RAZORPAY_WEBHOOK_SECRET", "RESEND_API_KEY", "SUPABASE_SERVICE_ROLE_KEY", "CRON_SECRET"];
export const SECRET_ASSIGNMENT = new RegExp(
  `(?:${SECRET_NAMES.join("|")})(?:=[A-Za-z0-9_+/-]{12,}|["']?\\s*[:=]\\s*["'][A-Za-z0-9_+/=-]{12,})`
);
/** Three base64url segments whose first decodes to a JSON object ('{"' encodes as "ey" + "J"). */
export const JWT_LITERAL = new RegExp(["e", "yJ[A-Za-z0-9_-]{10,}\\.e", "yJ[A-Za-z0-9_-]{10,}\\.[A-Za-z0-9_-]{10,}"].join(""));
const PATTERNS: Array<[string, RegExp]> = [
  ["razorpay key id", new RegExp(["rzp", "(?:test|live)", "[A-Za-z0-9]{10,}"].join("_"))],
  ["resend api key", new RegExp("\\b" + ["re", "[A-Za-z0-9]{8,}", "[A-Za-z0-9]{8,}"].join("_"))],
  ["webhook signing secret", new RegExp(["whsec", "[A-Za-z0-9+/=]{20,}"].join("_"))],
  ["supabase secret key", new RegExp(["sb", "secret", "[A-Za-z0-9_-]{10,}"].join("_"))],
  ["private key", new RegExp("-----BEGIN [A-Z ]*PRIVATE " + "KEY-----")],
  // S-L5 (sprint 2026-11-26): any JWT-shaped literal (header.payload.signature, base64url, header starting '{"'),
  // e.g. a Supabase anon or service_role key. Anon keys were hard-coded in 17 scripts; they now come from the env.
  ["jwt literal", JWT_LITERAL],
  ["supabase publishable key", new RegExp(["sb", "publishable", "[A-Za-z0-9_-]{16,}"].join("_"))],
  // env style (NAME=value) or a quoted literal (NAME: "value"). A reference to a variable is not a secret.
  ["secret assigned in code", SECRET_ASSIGNMENT],
];
const SKIP = /\.(png|jpe?g|gif|webp|ico|avif|woff2?|ttf|otf|mp4|webm|pdf|lockb)$|^package-lock\.json$|^bun\.lock/i;

describe("secret-assignment pattern", () => {
  // Values are assembled at runtime so this file itself never contains a match.
  const v = "abcdEFGH" + "1234ijkl";
  it("flags real-looking assignments", () => {
    for (const text of [`RAZORPAY_KEY_SECRET=${v}`, `RAZORPAY_KEY_SECRET: "${v}"`, `const RESEND_API_KEY = '${v}'`, `"CRON_SECRET": "${v}"`]) {
      expect(SECRET_ASSIGNMENT.test(text), text.slice(0, 22)).toBe(true);
    }
  });
  it("ignores names, empty templates and variable references", () => {
    for (const text of ["RAZORPAY_KEY_SECRET=", "RAZORPAY_KEY_SECRET=...", "RAZORPAY_KEY_SECRET: FAKE_TEST_ID", 'Deno.env.get("RAZORPAY_KEY_SECRET")']) {
      expect(SECRET_ASSIGNMENT.test(text), text).toBe(false);
    }
  });
});

describe("jwt literal pattern", () => {
  // A syntactically JWT-shaped value assembled at runtime (not a real token).
  const seg = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const jwt = `${seg({ alg: "HS256", typ: "JWT" })}.${seg({ role: "anon", iss: "supabase-demo" })}.${"s".repeat(43)}`;
  it("flags a JWT in any quoting", () => {
    for (const text of [`const KEY = '${jwt}';`, `"${jwt}"`, `Authorization: Bearer ${jwt}`]) expect(JWT_LITERAL.test(text)).toBe(true);
  });
  it("ignores env lookups and short base64", () => {
    for (const text of ["process.env.SUPABASE_ANON_KEY", "eyJhbGciOi", "data:image/png;base64,iVBORw0KGgo"]) expect(JWT_LITERAL.test(text)).toBe(false);
  });
});

describe.skipIf(tracked === null)("no committed secrets", () => {
  it("tracks no .env file except *.env.example templates", () => {
    const envFiles = (tracked ?? []).filter((f) => /(^|\/)\.env(\.|$)/.test(f) && !f.endsWith(".env.example"));
    expect(envFiles).toEqual([]);
  });

  it("contains no credential-shaped value in any tracked text file", () => {
    const hits: string[] = [];
    for (const file of tracked ?? []) {
      if (SKIP.test(file)) continue;
      let text: string;
      try {
        text = readFileSync(file, "utf8");
      } catch {
        continue; // deleted in the working tree
      }
      for (const [name, re] of PATTERNS) if (re.test(text)) hits.push(`${file}: ${name}`);
    }
    expect(hits).toEqual([]);
  });
});
