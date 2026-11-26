/**
 * Chrome profile-directory handling for the e2e harness (sprint 2026-11-26, S3).
 *
 * Why this exists: when Puppeteer creates its own temporary profile (`puppeteer_dev_chrome_profile-*`), it deletes it
 * in a process-exit hook that RE-THROWS any error. On Windows, Chrome's child processes can still hold
 * `first_party_sets.db(-journal)` for a moment after the main process exits, so that delete fails with EBUSY and the
 * unhandled rejection kills the whole Node test process (no summary line, suite aborted midway).
 *
 * The harness therefore passes its own `userDataDir` (Puppeteer then never deletes it) and removes it here instead,
 * retrying while Windows still has the files locked. Only EBUSY and EPERM are tolerated, and only for this
 * profile directory. Any other error is thrown as before. Nothing here affects test pass/fail accounting.
 */
import fs from "fs";
import os from "os";
import path from "path";

export const PROFILE_PREFIX = "probikers-e2e-chrome-";

/** Error codes Windows reports while Chrome's helper processes still hold profile files open. */
export const LOCKED_CODES = new Set(["EBUSY", "EPERM"]);

/** Creates a fresh, empty Chrome profile directory under the OS temp folder. */
export function makeProfileDir(base = os.tmpdir()) {
  return fs.mkdtempSync(path.join(base, PROFILE_PREFIX));
}

/**
 * Removes a profile directory made by `makeProfileDir`. Retries EBUSY/EPERM up to `retries` times, then gives up with a
 * warning and returns `false` (the OS temp cleanup removes the folder later). Returns `true` once it is removed. Any other error is
 * re-thrown. Refuses paths that are not harness profile directories, so it can never delete anything else.
 */
export async function removeProfileDir(dir, {
  rm = (p) => fs.promises.rm(p, { recursive: true, force: true }),
  retries = 10,
  delayMs = 200,
  warn = (m) => console.warn(m),
} = {}) {
  if (!path.basename(dir).startsWith(PROFILE_PREFIX)) throw new Error(`refusing to remove non-harness directory: ${dir}`);
  for (let attempt = 0; ; attempt++) {
    try {
      await rm(dir);
      return true;
    } catch (e) {
      if (!LOCKED_CODES.has(e?.code)) throw e;
      if (attempt >= retries) {
        warn(`[harness] Chrome profile ${dir} still locked (${e.code}) after ${retries} retries; left for OS temp cleanup`);
        return false;
      }
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
}
