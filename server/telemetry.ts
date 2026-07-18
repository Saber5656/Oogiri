import { appendFile, chmod, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import type { TelemetryEvent } from "../shared/contracts.js";

export interface TelemetrySink {
  record(event: TelemetryEvent): Promise<void>;
}

export class NoopTelemetrySink implements TelemetrySink {
  async record(event: TelemetryEvent) {
    void event;
  }
}

export class JsonlTelemetrySink implements TelemetrySink {
  private readonly ready: Promise<void>;
  private serial = Promise.resolve();
  private lastCompactedAt = 0;
  private readonly retentionTimer: NodeJS.Timeout;

  constructor(
    private readonly filePath = path.resolve(".data/telemetry.jsonl"),
    private readonly retentionMs = 30 * 24 * 60 * 60_000,
  ) {
    this.ready = this.compact();
    this.retentionTimer = setInterval(() => {
      this.serial = this.serial.then(() => this.compact()).catch(() => undefined);
    }, 24 * 60 * 60_000);
    this.retentionTimer.unref();
  }

  record(event: TelemetryEvent) {
    this.serial = this.serial.then(async () => {
      await this.ready;
      if (Date.now() - this.lastCompactedAt >= 24 * 60 * 60_000) await this.compact();
      const line = JSON.stringify({ receivedAt: new Date().toISOString(), ...event });
      await appendFile(this.filePath, `${line}\n`, { encoding: "utf8", mode: 0o600 });
      await chmod(this.filePath, 0o600);
    });
    return this.serial;
  }

  private async compact() {
    await mkdir(path.dirname(this.filePath), { recursive: true, mode: 0o700 });
    let contents: string;
    try {
      contents = await readFile(this.filePath, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      this.lastCompactedAt = Date.now();
      return;
    }
    const cutoff = Date.now() - this.retentionMs;
    const retained = contents
      .split("\n")
      .filter(Boolean)
      .filter((line) => {
        try {
          const value = JSON.parse(line) as { receivedAt?: string };
          return typeof value.receivedAt === "string" && new Date(value.receivedAt).getTime() >= cutoff;
        } catch {
          return false;
        }
      });
    const temporaryPath = `${this.filePath}.tmp`;
    await writeFile(temporaryPath, retained.length ? `${retained.join("\n")}\n` : "", { encoding: "utf8", mode: 0o600 });
    await rename(temporaryPath, this.filePath);
    this.lastCompactedAt = Date.now();
  }
}
