// @vitest-environment node
import { describe, it, expect } from "vitest";
import { runExclusive } from "../../../supabase/functions/send-notifications/lock";

/** A fake lock with the same semantics as acquire_scheduler_lock: atomic test-and-set, holder-checked release. */
function fakeLock() {
  let holder: string | null = null;
  return {
    acquire: (id: string) => async () => { if (holder) return false; holder = id; return true; },
    release: (id: string) => async () => { if (holder === id) holder = null; },
    get held() { return holder; },
  };
}

describe("runExclusive", () => {
  it("only one of several concurrent invocations runs the batch; the others skip", async () => {
    const lock = fakeLock();
    let running = 0, maxRunning = 0, sends = 0;
    const batch = async () => {
      running++; maxRunning = Math.max(maxRunning, running);
      await new Promise((r) => setTimeout(r, 20));
      sends++; running--;
      return "done";
    };
    const results = await Promise.all(
      Array.from({ length: 8 }, (_, n) => runExclusive({ acquire: lock.acquire(`h${n}`), release: lock.release(`h${n}`) }, batch))
    );
    expect(results.filter((r) => r.ran)).toHaveLength(1);
    expect(sends).toBe(1);
    expect(maxRunning).toBe(1);
    expect(lock.held).toBeNull();
  });

  it("releases the lock when the batch throws, and rethrows", async () => {
    const lock = fakeLock();
    await expect(runExclusive({ acquire: lock.acquire("a"), release: lock.release("a") }, async () => { throw new Error("boom"); })).rejects.toThrow("boom");
    expect(lock.held).toBeNull();
    expect((await runExclusive({ acquire: lock.acquire("b"), release: lock.release("b") }, async () => 1)).ran).toBe(true);
  });

  it("a failing release does not fail the run", async () => {
    const r = await runExclusive({ acquire: async () => true, release: async () => { throw new Error("rpc down"); } }, async () => 42);
    expect(r).toEqual({ ran: true, value: 42 });
  });

  it("an acquire error propagates (the function answers 500 and sends nothing)", async () => {
    let ran = false;
    await expect(runExclusive({ acquire: async () => { throw new Error("rpc down"); }, release: async () => {} }, async () => { ran = true; })).rejects.toThrow("rpc down");
    expect(ran).toBe(false);
  });
});
