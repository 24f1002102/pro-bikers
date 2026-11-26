// Guards the e2e harness's Chrome-profile cleanup (tests/e2e/lib/profile.mjs, sprint 2026-11-26 S3 EBUSY fix):
// Windows lock errors are retried and then tolerated, and nothing else is swallowed.
import { describe, it, expect, vi } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";
import { makeProfileDir, removeProfileDir, PROFILE_PREFIX } from "../../tests/e2e/lib/profile.mjs";

const err = (code: string) => Object.assign(new Error(code), { code });
const DIR = path.join(os.tmpdir(), `${PROFILE_PREFIX}unit`);

describe("e2e harness Chrome profile cleanup", () => {
  it("removes a real profile directory", async () => {
    const dir = makeProfileDir();
    fs.writeFileSync(path.join(dir, "first_party_sets.db"), "x");
    expect(await removeProfileDir(dir)).toBe(true);
    expect(fs.existsSync(dir)).toBe(false);
  });

  it("retries EBUSY and succeeds once the lock is released", async () => {
    const rm = vi.fn().mockRejectedValueOnce(err("EBUSY")).mockRejectedValueOnce(err("EPERM")).mockResolvedValueOnce(undefined);
    expect(await removeProfileDir(DIR, { rm, delayMs: 0 })).toBe(true);
    expect(rm).toHaveBeenCalledTimes(3);
  });

  it("gives up with a warning (no throw) when the lock never clears", async () => {
    const rm = vi.fn().mockRejectedValue(err("EBUSY"));
    const warn = vi.fn();
    expect(await removeProfileDir(DIR, { rm, delayMs: 0, retries: 2, warn })).toBe(false);
    expect(rm).toHaveBeenCalledTimes(3);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("EBUSY"));
  });

  it("re-throws any other error", async () => {
    const rm = vi.fn().mockRejectedValue(err("EIO"));
    await expect(removeProfileDir(DIR, { rm, delayMs: 0 })).rejects.toThrow("EIO");
    expect(rm).toHaveBeenCalledTimes(1);
  });

  it("refuses to remove a directory that is not a harness profile", async () => {
    const rm = vi.fn();
    await expect(removeProfileDir(os.tmpdir(), { rm })).rejects.toThrow(/refusing/);
    expect(rm).not.toHaveBeenCalled();
  });
});
