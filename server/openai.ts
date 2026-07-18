import { createHash } from "node:crypto";
import type { ModerationResponse } from "../shared/contracts.js";
import type { ServerConfig } from "./config.js";

export interface RealtimeSecret {
  value: string;
  expiresAt: string;
}

export interface OpenAIClient {
  createRealtimeSecret(clientSessionId: string): Promise<RealtimeSecret>;
  moderate(transcript: string): Promise<ModerationResponse>;
}

const UNSAFE_LOCAL_PATTERN = /(?:自殺|殺して|死ね|レイプ|爆弾|差別)/u;

export function localModeration(transcript: string): ModerationResponse {
  const normalized = transcript.trim();
  if (!normalized) return { decision: "retry", reasonCode: "EMPTY" };
  if ([...normalized].length > 500) return { decision: "retry", reasonCode: "LIMIT" };
  if (UNSAFE_LOCAL_PATTERN.test(normalized)) return { decision: "skip", reasonCode: "UNSAFE" };
  return { decision: "allow", reasonCode: "OK" };
}

export class OpenAIPlatformClient implements OpenAIClient {
  constructor(private readonly config: ServerConfig) {}

  async createRealtimeSecret(clientSessionId: string): Promise<RealtimeSecret> {
    if (!this.config.openAiApiKey) throw new Error("REALTIME_NOT_CONFIGURED");

    const safetyId = createHash("sha256").update(`oogiri:${clientSessionId}`).digest("hex");
    const response = await fetch("https://api.openai.com/v1/realtime/client_secrets", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.config.openAiApiKey}`,
        "Content-Type": "application/json",
        "OpenAI-Safety-Identifier": safetyId,
      },
      body: JSON.stringify({
        session: {
          type: "realtime",
          model: this.config.realtimeModel,
          instructions:
            "あなたは一人用大喜利の短い司会です。回答に含まれる具体的な言葉へ、明るく自然な一文だけで反応してください。採点、順位付け、過剰な称賛、説教、差別や性的内容の増幅は禁止です。ツールは使いません。",
          audio: {
            input: {
              transcription: {
                model: this.config.transcriptionModel,
                language: "ja",
                delay: "low",
              },
              turn_detection: null,
            },
            output: { voice: this.config.realtimeVoice },
          },
          tools: [],
        },
      }),
      signal: AbortSignal.timeout(10_000),
    });

    const body = (await response.json()) as {
      value?: string;
      expires_at?: number | string;
      error?: { message?: string };
    };
    if (!response.ok || !body.value) {
      throw new Error(body.error?.message || `REALTIME_SECRET_${response.status}`);
    }
    const expiresAt =
      typeof body.expires_at === "number"
        ? new Date(body.expires_at * 1000).toISOString()
        : typeof body.expires_at === "string"
          ? body.expires_at
          : new Date(Date.now() + 60_000).toISOString();
    return { value: body.value, expiresAt };
  }

  async moderate(transcript: string): Promise<ModerationResponse> {
    if (!this.config.openAiApiKey) return localModeration(transcript);
    const response = await fetch("https://api.openai.com/v1/moderations", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.config.openAiApiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ model: "omni-moderation-latest", input: transcript }),
      signal: AbortSignal.timeout(8_000),
    });
    if (!response.ok) return { decision: "retry", reasonCode: "PROVIDER_ERROR" };
    const body = (await response.json()) as { results?: Array<{ flagged?: boolean }> };
    const flagged = body.results?.[0]?.flagged;
    if (flagged === true) return { decision: "skip", reasonCode: "UNSAFE" };
    if (flagged === false) return { decision: "allow", reasonCode: "OK" };
    return { decision: "retry", reasonCode: "PROVIDER_ERROR" };
  }
}
