import type { TopicId } from "../../shared/contracts";

export type TranscriptStatus = "idle" | "pending" | "completed" | "failed";
export type ModerationStatus = "idle" | "pending" | "allowed" | "blocked" | "error";

export interface AttemptIdentity {
  connectionGeneration: number;
  roundId: string;
  attemptNo: 1 | 2;
  operationId: string;
}

export interface AttemptRecord extends AttemptIdentity {
  topicId: TopicId;
  providerItemId?: string;
  responseId?: string;
  transcriptStatus: TranscriptStatus;
  moderationStatus: ModerationStatus;
  abandonedAt?: number;
}

export function attemptKey(identity: AttemptIdentity) {
  return `${identity.connectionGeneration}:${identity.roundId}:${identity.attemptNo}:${identity.operationId}`;
}

export class AttemptLedger {
  private readonly records = new Map<string, AttemptRecord>();

  begin(identity: Omit<AttemptIdentity, "operationId"> & { topicId: TopicId }) {
    const operationId = crypto.randomUUID();
    const record: AttemptRecord = {
      ...identity,
      operationId,
      transcriptStatus: "idle",
      moderationStatus: "idle",
    };
    this.records.set(attemptKey(record), record);
    return record;
  }

  current(identity: AttemptIdentity) {
    return this.records.get(attemptKey(identity));
  }

  update(identity: AttemptIdentity, update: Partial<Omit<AttemptRecord, keyof AttemptIdentity | "topicId">>) {
    const current = this.current(identity);
    if (!current || current.abandonedAt !== undefined) return null;
    const next = { ...current, ...update };
    this.records.set(attemptKey(identity), next);
    return next;
  }

  accepts(identity: AttemptIdentity, values: { providerItemId?: string; responseId?: string } = {}) {
    const record = this.current(identity);
    if (!record || record.abandonedAt !== undefined) return false;
    if (values.providerItemId && record.providerItemId && values.providerItemId !== record.providerItemId) return false;
    if (values.responseId && record.responseId && values.responseId !== record.responseId) return false;
    return true;
  }

  abandon(identity: AttemptIdentity, at = Date.now()) {
    const current = this.current(identity);
    if (!current) return null;
    const next = { ...current, abandonedAt: at };
    this.records.set(attemptKey(identity), next);
    return next;
  }

  clear() {
    this.records.clear();
  }
}
