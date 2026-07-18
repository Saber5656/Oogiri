import { describe, expect, it } from "vitest";
import { acceptsGeneration, responseMetadataMatches } from "../src/realtime";
import { AttemptLedger } from "../src/game/ledger";

const baseIdentity = { connectionGeneration: 3, roundId: "round-1", attemptNo: 1 as const };

describe("AttemptLedger", () => {
  it("rejects mismatched and abandoned provider events", () => {
    const ledger = new AttemptLedger();
    const identity = ledger.begin({ ...baseIdentity, topicId: "remote-meeting" });
    ledger.update(identity, { providerItemId: "item-current", responseId: "response-current" });
    expect(ledger.accepts(identity, { providerItemId: "item-current", responseId: "response-current" })).toBe(true);
    expect(ledger.accepts(identity, { providerItemId: "item-stale" })).toBe(false);
    ledger.abandon(identity, 100);
    expect(ledger.accepts(identity, { providerItemId: "item-current" })).toBe(false);
    expect(ledger.update(identity, { moderationStatus: "allowed" })).toBeNull();
  });

  it("separates retry attempts and connection generations", () => {
    const ledger = new AttemptLedger();
    const identity = ledger.begin({ ...baseIdentity, topicId: "remote-meeting" });
    const retry = ledger.begin({ ...baseIdentity, attemptNo: 2 as const, topicId: "remote-meeting" });
    expect(ledger.current(identity)?.attemptNo).toBe(1);
    expect(ledger.current(retry)?.attemptNo).toBe(2);
    expect(acceptsGeneration(4, 3)).toBe(false);
    expect(acceptsGeneration(4, 4)).toBe(true);
  });

  it("rejects reordered responses from another attempt or request", () => {
    const expected = { kind: "reaction", roundId: "round-1", attemptNo: "2", requestId: "request-new" };
    expect(responseMetadataMatches({ ...expected }, expected)).toBe(true);
    expect(responseMetadataMatches({ ...expected, attemptNo: "1" }, expected)).toBe(false);
    expect(responseMetadataMatches({ ...expected, requestId: "request-old" }, expected)).toBe(false);
  });
});
