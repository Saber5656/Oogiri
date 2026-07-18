import { describe, expect, it } from "vitest";
import { remainingSeconds } from "../src/timers";

describe("remainingSeconds", () => {
  it("enforces 15 and 30 second deadlines without decrement drift", () => {
    expect(remainingSeconds(15_000, 0)).toBe(15);
    expect(remainingSeconds(15_000, 14_999)).toBe(1);
    expect(remainingSeconds(15_000, 15_000)).toBe(0);
    expect(remainingSeconds(30_000, 31_000)).toBe(0);
  });
});
