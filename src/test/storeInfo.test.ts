// @vitest-environment node
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

// Phase 8 Slice A: two hard-coded WhatsApp numbers (919876543210 and 919884057575) used to be scattered
// across src/. Everything should now read src/lib/storeInfo.ts's STORE.whatsappNumber instead. This test
// walks the whole src/ tree and fails if either raw number reappears anywhere but storeInfo.ts itself.

const SRC_DIR = path.resolve(__dirname, "..");
// Built via concatenation so this test file's own source text never contains the literal banned
// strings (otherwise it would fail its own scan, since this file lives under src/).
const BANNED_NUMBERS = ["9198" + "76543210", "9198" + "84057575"];
const ALLOWED_FILE = path.resolve(SRC_DIR, "lib", "storeInfo.ts");
const THIS_FILE = path.resolve(__dirname, "storeInfo.test.ts");

const TEXT_EXTENSIONS = new Set([".ts", ".tsx", ".js", ".jsx", ".css", ".json"]);

function collectFiles(dir: string): string[] {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectFiles(fullPath));
    } else if (TEXT_EXTENSIONS.has(path.extname(entry.name))) {
      files.push(fullPath);
    }
  }
  return files;
}

describe("storeInfo: no stray hard-coded WhatsApp numbers", () => {
  const files = collectFiles(SRC_DIR).filter((f) => f !== ALLOWED_FILE && f !== THIS_FILE);

  it("found more than a handful of source files to scan (sanity check)", () => {
    expect(files.length).toBeGreaterThan(50);
  });

  for (const number of BANNED_NUMBERS) {
    it(`contains no occurrence of ${number} outside storeInfo.ts`, () => {
      const offenders = files.filter((file) => fs.readFileSync(file, "utf8").includes(number));
      expect(offenders).toEqual([]);
    });
  }

  it("storeInfo.ts itself still defines the canonical whatsappNumber", () => {
    const content = fs.readFileSync(ALLOWED_FILE, "utf8");
    expect(content).toContain("919142666663");
  });
});

describe("store contact links (owner confirmed the WhatsApp Business number on 2026-11-19)", () => {
  it("calls go to the phone number, chats go to the WhatsApp Business number", async () => {
    const { STORE } = await import("../lib/storeInfo");
    expect(STORE.telUrl()).toBe("tel:+919884057575");
    expect(STORE.whatsappUrl()).toBe("https://wa.me/919142666663");
    expect(STORE.whatsappUrl("Hi there")).toBe("https://wa.me/919142666663?text=Hi%20there");
  });
});
