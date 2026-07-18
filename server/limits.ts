import { randomUUID } from "node:crypto";

interface Reservation {
  expiresAt: number;
}

export class SessionLimiter {
  private readonly reservations = new Map<string, Reservation>();
  private readonly mintTimes: number[] = [];

  constructor(
    private readonly maxMintsPerHour: number,
    private readonly maxConcurrent: number,
    private readonly reservationTtlMs = 5 * 60_000,
    private readonly now = () => Date.now(),
  ) {}

  reserve() {
    this.prune();
    const oneHourAgo = this.now() - 60 * 60_000;
    while (this.mintTimes[0] !== undefined && this.mintTimes[0] < oneHourAgo) {
      this.mintTimes.shift();
    }
    if (this.mintTimes.length >= this.maxMintsPerHour) {
      return { ok: false as const, reason: "MINT_LIMIT" as const };
    }
    if (this.reservations.size >= this.maxConcurrent) {
      return { ok: false as const, reason: "CONCURRENT_LIMIT" as const };
    }

    const id = randomUUID();
    const expiresAt = this.now() + this.reservationTtlMs;
    this.reservations.set(id, { expiresAt });
    this.mintTimes.push(this.now());
    return { ok: true as const, id, expiresAt };
  }

  release(id: string) {
    return this.reservations.delete(id);
  }

  snapshot() {
    this.prune();
    return { active: this.reservations.size, mintsInWindow: this.mintTimes.length };
  }

  private prune() {
    const now = this.now();
    for (const [id, reservation] of this.reservations) {
      if (reservation.expiresAt <= now) this.reservations.delete(id);
    }
  }
}
