import { describe, expect, it } from "vitest";
import { SessionLimiter } from "../server/limits";

describe("SessionLimiter", () => {
  it("enforces concurrency and releases reservations", () => {
    const limiter = new SessionLimiter(10, 1);
    const first = limiter.reserve();
    expect(first.ok).toBe(true);
    expect(limiter.reserve()).toMatchObject({ ok: false, reason: "CONCURRENT_LIMIT" });
    if (first.ok) limiter.release(first.id);
    expect(limiter.reserve().ok).toBe(true);
  });

  it("expires old reservations", () => {
    let now = 1_000;
    const limiter = new SessionLimiter(10, 1, 100, () => now);
    expect(limiter.reserve().ok).toBe(true);
    now += 101;
    expect(limiter.reserve().ok).toBe(true);
  });

  it("enforces the hourly mint ceiling even after reservations expire", () => {
    let now = 1_000;
    const limiter = new SessionLimiter(2, 2, 10, () => now);
    expect(limiter.reserve().ok).toBe(true);
    now += 11;
    expect(limiter.reserve().ok).toBe(true);
    now += 11;
    expect(limiter.reserve()).toMatchObject({ ok: false, reason: "MINT_LIMIT" });
    now += 60 * 60_000;
    expect(limiter.reserve().ok).toBe(true);
  });
});
