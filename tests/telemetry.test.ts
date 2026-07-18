import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { sanitizeTelemetryEvent } from "../server/app";
import { JsonlTelemetrySink } from "../server/telemetry";
import type { TelemetryEvent } from "../shared/contracts";

const temporaryDirectories: string[] = [];
afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

describe("telemetry privacy boundary", () => {
  const valid: TelemetryEvent = {
    event: "round_completed",
    clientSessionIdHash: "a".repeat(64),
    runtimeMode: "local",
    roundNumber: 1,
    durationsMs: { transcription: 120 },
  };

  it("rebuilds valid data and rejects nested content or fake hashes", () => {
    expect(sanitizeTelemetryEvent(valid)).toEqual(valid);
    expect(sanitizeTelemetryEvent({ ...valid, clientSessionIdHash: "回答本文" })).toBeNull();
    expect(sanitizeTelemetryEvent({ ...valid, durationsMs: { transcript: "秘密" } })).toBeNull();
    expect(sanitizeTelemetryEvent({ ...valid, usage: { outputAudioTokens: -1 } })).toBeNull();
  });

  it("removes expired rows before appending new metrics", async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), "oogiri-telemetry-"));
    temporaryDirectories.push(directory);
    const filePath = path.join(directory, "telemetry.jsonl");
    await writeFile(filePath, `${JSON.stringify({ receivedAt: "2000-01-01T00:00:00.000Z", event: "old-canary" })}\n`);
    const sink = new JsonlTelemetrySink(filePath, 1_000);
    await sink.record(valid);
    const contents = await readFile(filePath, "utf8");
    expect(contents).not.toContain("old-canary");
    expect(contents).toContain("round_completed");
  });
});
