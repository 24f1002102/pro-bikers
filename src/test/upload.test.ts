import { describe, it, expect, vi, beforeEach } from "vitest";
import { checkStorageBucketHealth } from "@/lib/upload";
import { supabase } from "@/lib/supabase";

vi.mock("@/lib/supabase", () => ({
  supabase: {
    storage: { from: vi.fn() },
  },
}));

/**
 * R-06: the storage health probe used to report `available: true` for any error other than one containing
 * "not found" (a network failure, 401/403, CORS, a 5xx, ...), so ProductsManagement could show "Storage
 * bucket active and ready." right before an upload failed for one of those reasons.
 */
describe("checkStorageBucketHealth (R-06)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  function mockList(result: { error: { message: string } | null }) {
    vi.mocked(supabase.storage.from).mockReturnValue({
      list: vi.fn().mockResolvedValue(result),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);
  }

  it("is available when the list call succeeds", async () => {
    mockList({ error: null });
    const result = await checkStorageBucketHealth();
    expect(result).toEqual({ available: true, message: "Storage bucket active and ready." });
  });

  it("is unavailable with a specific message when the bucket is not found", async () => {
    mockList({ error: { message: "Bucket not found" } });
    const result = await checkStorageBucketHealth();
    expect(result.available).toBe(false);
    expect(result.message).toContain("not found");
  });

  it("is unavailable for a network failure, not silently healthy", async () => {
    mockList({ error: { message: "Failed to fetch" } });
    const result = await checkStorageBucketHealth();
    expect(result.available).toBe(false);
    expect(result.message).toBe("Failed to fetch");
  });

  it("is unavailable for a 401/403-style permission error", async () => {
    mockList({ error: { message: "The resource was not authorized" } });
    const result = await checkStorageBucketHealth();
    expect(result.available).toBe(false);
  });

  it("is unavailable for a generic 5xx/CORS-style error", async () => {
    mockList({ error: { message: "Internal Server Error" } });
    const result = await checkStorageBucketHealth();
    expect(result.available).toBe(false);
    expect(result.message).toBe("Internal Server Error");
  });

  it("is unavailable when the call throws instead of returning an error", async () => {
    vi.mocked(supabase.storage.from).mockReturnValue({
      list: vi.fn().mockRejectedValue(new Error("boom")),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);
    const result = await checkStorageBucketHealth();
    expect(result).toEqual({ available: false, message: "boom" });
  });
});
