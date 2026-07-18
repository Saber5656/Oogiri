export const TOPICS = [
  {
    id: "remote-meeting",
    category: "こんな○○は嫌だ",
    text: "こんなオンライン会議は嫌だ。どんな会議？",
  },
  {
    id: "future-fridge",
    category: "ありそうでない○○",
    text: "ありそうでない、未来の冷蔵庫の新機能とは？",
  },
  {
    id: "cat-manager",
    category: "言いそうで言わない一言",
    text: "猫の上司が、部下に言いそうで言わない一言とは？",
  },
] as const;

export type TopicId = (typeof TOPICS)[number]["id"];
export type AnswerMode = "voice" | "text";
export type RuntimeMode = "local" | "realtime";

export type ModerationReason = "OK" | "EMPTY" | "UNSAFE" | "LIMIT" | "PROVIDER_ERROR";
export type ModerationDecision = "allow" | "retry" | "skip" | "end_session";

export interface SessionRequest {
  clientSessionId: string;
  locale: "ja-JP";
  mode: "voice-value-spike";
}

export interface SessionResponse {
  clientSecret: string;
  expiresAt: string;
  sessionConfigVersion: "spike-v1";
  roundLimit: 3;
  maxSessionSeconds: 300;
}

export interface ModerationRequest {
  clientSessionId: string;
  roundId: string;
  attemptNo: 1 | 2;
  runtimeMode: RuntimeMode;
  providerItemId?: string;
  transcript: string;
}

export interface ModerationResponse {
  decision: ModerationDecision;
  reasonCode: ModerationReason;
}

export const TELEMETRY_EVENTS = [
  "session_started",
  "round_completed",
  "session_completed",
  "session_error",
  "experience_rated",
] as const;

export interface TelemetryEvent {
  event: (typeof TELEMETRY_EVENTS)[number];
  clientSessionIdHash: string;
  runtimeMode: RuntimeMode;
  roundNumber?: number;
  durationsMs?: {
    connection?: number;
    transcription?: number;
    reactionFirstAudio?: number;
    reactionTotal?: number;
  };
  usage?: {
    inputTextTokens?: number;
    inputAudioTokens?: number;
    outputTextTokens?: number;
    outputAudioTokens?: number;
    cachedTokens?: number;
  };
  ratings?: {
    fun: 1 | 2 | 3 | 4 | 5;
    live: 1 | 2 | 3 | 4 | 5;
    replay: 1 | 2 | 3 | 4 | 5;
    natural: 1 | 2 | 3 | 4 | 5;
  };
  errorCode?: string;
}

export function topicAt(index: number) {
  return TOPICS[index] ?? null;
}
