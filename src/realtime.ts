import type { SessionResponse } from "../shared/contracts";

type RealtimeEvent = Record<string, unknown> & { type: string; event_id?: string };

interface Waiter {
  predicate: (event: RealtimeEvent) => boolean;
  resolve: (event: RealtimeEvent) => void;
  reject: (error: Error) => void;
  timeout: number;
  generation: number;
  operationEpoch: number;
}

export interface RealtimeUsage {
  inputTextTokens?: number;
  inputAudioTokens?: number;
  outputTextTokens?: number;
  outputAudioTokens?: number;
  cachedTokens?: number;
}

export interface RealtimeResponse {
  responseId: string;
  transcript: string;
  usage?: RealtimeUsage;
}

export class RealtimeVoice {
  private peer: RTCPeerConnection | null = null;
  private channel: RTCDataChannel | null = null;
  private stream: MediaStream | null = null;
  private micTrack: MediaStreamTrack | null = null;
  private audioTransceiver: RTCRtpTransceiver | null = null;
  private audio: HTMLAudioElement | null = null;
  private activeInputItemId: string | null = null;
  private activeResponseId: string | null = null;
  private responsePending = false;
  private muted = false;
  private generation = 0;
  private waiters = new Set<Waiter>();
  private operationEpoch = 0;
  private activeCaptureEpoch = 0;
  private seenInputItemIds = new Set<string>();
  private ignoredInputItemIds = new Set<string>();
  private commitInFlight = false;
  private quarantineNextCommit = false;

  onPartialTranscript: ((transcript: string, itemId: string, generation: number) => void) | null = null;
  onError: ((code: string) => void) | null = null;

  get connectionGeneration() {
    return this.generation;
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    if (this.audio) this.audio.muted = muted;
  }

  async connect(clientSessionId: string, requestMicrophone = false) {
    await this.close();
    const sessionResponse = await fetch("/api/realtime/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ clientSessionId, locale: "ja-JP", mode: "voice-value-spike" }),
    });
    if (!sessionResponse.ok) throw new Error(await responseCode(sessionResponse, "REALTIME_SESSION_FAILED"));
    const session = (await sessionResponse.json()) as SessionResponse;

    try {
      const peer = new RTCPeerConnection();
      const audio = document.createElement("audio");
      audio.autoplay = true;
      audio.muted = this.muted;
      audio.setAttribute("aria-hidden", "true");
      peer.ontrack = (event) => {
        audio.srcObject = event.streams[0] ?? new MediaStream([event.track]);
        void audio.play().catch(() => undefined);
      };

      const audioTransceiver = peer.addTransceiver("audio", { direction: "sendrecv" });

      const channel = peer.createDataChannel("oai-events");
      const connectionGeneration = this.generation + 1;
      this.generation = connectionGeneration;
      channel.addEventListener("message", (event) => this.receive(String(event.data), connectionGeneration));
      channel.addEventListener("close", () => this.rejectWaiters(new Error("REALTIME_CHANNEL_CLOSED")));
      channel.addEventListener("error", () => this.onError?.("REALTIME_CHANNEL_ERROR"));

      this.peer = peer;
      this.channel = channel;
      this.audioTransceiver = audioTransceiver;
      this.audio = audio;
      if (requestMicrophone) await this.ensureMicrophone();

      const offer = await peer.createOffer();
      await peer.setLocalDescription(offer);
      if (!offer.sdp) throw new Error("REALTIME_OFFER_MISSING");
      const sdpResponse = await fetch("https://api.openai.com/v1/realtime/calls", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${session.clientSecret}`,
          "Content-Type": "application/sdp",
        },
        body: offer.sdp,
      });
      if (!sdpResponse.ok) throw new Error(`REALTIME_CONNECT_${sdpResponse.status}`);
      await peer.setRemoteDescription({ type: "answer", sdp: await sdpResponse.text() });

      await this.waitForChannel(channel);
      return this.generation;
    } catch (error) {
      await this.close();
      throw error;
    }
  }

  async presentPrompt(topic: string, roundId: string) {
    return this.createResponse(
      `次のお題を、そのまま一度だけ読み上げてください。「${topic}」説明や回答例は付けないでください。`,
      { kind: "prompt", roundId },
    );
  }

  async startCapture() {
    const operationEpoch = this.beginOperation();
    await this.ensureMicrophone();
    if (operationEpoch !== this.operationEpoch) throw new Error("REALTIME_OPERATION_SUPERSEDED");
    this.activeCaptureEpoch = operationEpoch;
    this.activeInputItemId = null;
    const clearId = eventId("clear");
    this.send({ type: "input_audio_buffer.clear", event_id: clearId });
    await this.waitFor((event) => event.type === "input_audio_buffer.cleared", 5_000, operationEpoch);
    if (!this.micTrack) throw new Error("MICROPHONE_NOT_READY");
    this.micTrack.enabled = true;
  }

  async stopCapture() {
    if (!this.micTrack) throw new Error("MICROPHONE_NOT_READY");
    this.micTrack.enabled = false;
    const commitId = eventId("commit");
    this.commitInFlight = true;
    this.send({ type: "input_audio_buffer.commit", event_id: commitId });
    const operationEpoch = this.activeCaptureEpoch || this.operationEpoch;
    const committed = await this.waitFor(
      (event) => event.type === "input_audio_buffer.committed" && !this.seenInputItemIds.has(stringValue(event, "item_id")),
      8_000,
      operationEpoch,
    );
    const itemId = stringValue(committed, "item_id");
    this.commitInFlight = false;
    if (!itemId) throw new Error("TRANSCRIPT_ITEM_MISSING");
    const completed = await this.waitFor(
      (event) =>
        event.type === "conversation.item.input_audio_transcription.completed" &&
        stringValue(event, "item_id") === itemId,
      20_000,
      operationEpoch,
    );
    this.seenInputItemIds.add(itemId);
    return { itemId, transcript: stringValue(completed, "transcript").trim() };
  }

  async cancelCapture() {
    const operationEpoch = this.beginOperation();
    if (this.micTrack) this.micTrack.enabled = false;
    if (this.activeInputItemId) this.ignoredInputItemIds.add(this.activeInputItemId);
    if (this.commitInFlight && !this.activeInputItemId) this.quarantineNextCommit = true;
    if (this.channel?.readyState === "open") {
      this.send({ type: "input_audio_buffer.clear", event_id: eventId("abandon") });
      await this.waitFor((event) => event.type === "input_audio_buffer.cleared", 5_000, operationEpoch).catch(() => undefined);
    }
  }

  async deleteItem(itemId: string) {
    if (!this.channel || this.channel.readyState !== "open") return;
    this.send({ type: "conversation.item.delete", event_id: eventId("delete"), item_id: itemId });
    await this.waitFor(
      (event) => event.type === "conversation.item.deleted" && stringValue(event, "item_id") === itemId,
      5_000,
    ).catch(() => undefined);
  }

  async createTextItem(text: string) {
    const operationEpoch = this.beginOperation();
    const itemId = eventId("text_item");
    this.send({
      type: "conversation.item.create",
      event_id: eventId("create"),
      item: { id: itemId, type: "message", role: "user", content: [{ type: "input_text", text }] },
    });
    await this.waitFor(
      (event) =>
        (event.type === "conversation.item.added" || event.type === "conversation.item.done") &&
        stringValue((event.item as RealtimeEvent | undefined) ?? event, "id") === itemId,
      8_000,
      operationEpoch,
    );
    return itemId;
  }

  async react(topic: string, itemId: string, roundId: string, attemptNo: number) {
    return this.createResponse(
      `お題は「${topic}」です。直前に参照したユーザー回答の具体的な言葉を一つ拾い、明るく自然な日本語一文だけで反応してください。採点や順位付けはしないでください。`,
      { kind: "reaction", roundId, attemptNo: String(attemptNo) },
      itemId,
    );
  }

  async stopOutput() {
    const operationEpoch = this.beginOperation();
    if (!this.channel || this.channel.readyState !== "open") {
      this.closeMediaResources();
      return;
    }
    const responseId = this.activeResponseId;
    if (responseId || this.responsePending) {
      this.send({
        type: "response.cancel",
        event_id: eventId("cancel"),
        ...(responseId ? { response_id: responseId } : {}),
      });
    }
    this.send({ type: "output_audio_buffer.clear", event_id: eventId("output_clear") });
    await this.waitFor(
      (event) => {
        if (event.type !== "output_audio_buffer.cleared") return false;
        const eventResponseId = stringValue(event, "response_id");
        return !responseId || !eventResponseId || eventResponseId === responseId;
      },
      5_000,
      operationEpoch,
    );
  }

  async abortOperations(fatal = false) {
    const operationEpoch = this.beginOperation();
    if (this.micTrack) this.micTrack.enabled = false;
    if (this.activeInputItemId) this.ignoredInputItemIds.add(this.activeInputItemId);
    if (this.commitInFlight && !this.activeInputItemId) this.quarantineNextCommit = true;
    if (!this.channel || this.channel.readyState !== "open") {
      if (fatal) this.closeMediaResources();
      return;
    }
    this.send({ type: "input_audio_buffer.clear", event_id: eventId("abort_input") });
    if (!fatal) await this.waitFor((event) => event.type === "input_audio_buffer.cleared", 5_000, operationEpoch).catch(() => undefined);
    if (this.activeResponseId || this.responsePending) {
      this.send({
        type: "response.cancel",
        event_id: eventId("abort_response"),
        ...(this.activeResponseId ? { response_id: this.activeResponseId } : {}),
      });
      this.send({ type: "output_audio_buffer.clear", event_id: eventId("abort_output") });
    }
    if (fatal) this.closeMediaResources();
  }

  async close() {
    this.generation += 1;
    this.operationEpoch += 1;
    this.rejectWaiters(new Error("REALTIME_CLOSED"));
    this.closeMediaResources();
  }

  private closeMediaResources() {
    if (this.micTrack) this.micTrack.enabled = false;
    for (const track of this.stream?.getTracks() ?? []) track.stop();
    this.channel?.close();
    this.peer?.close();
    if (this.audio) {
      this.audio.pause();
      this.audio.srcObject = null;
    }
    this.peer = null;
    this.channel = null;
    this.stream = null;
    this.micTrack = null;
    this.audioTransceiver = null;
    this.audio = null;
    this.activeInputItemId = null;
    this.activeResponseId = null;
    this.responsePending = false;
    this.activeCaptureEpoch = 0;
    this.seenInputItemIds.clear();
    this.ignoredInputItemIds.clear();
    this.commitInFlight = false;
    this.quarantineNextCommit = false;
  }

  private async createResponse(instructions: string, metadata: Record<string, string>, itemId?: string) {
    const operationEpoch = this.beginOperation();
    const responseEventId = eventId("response");
    const responseMetadata = { ...metadata, requestId: responseEventId };
    const input = itemId
      ? [{ type: "item_reference", id: itemId }]
      : [{ type: "message", role: "user", content: [{ type: "input_text", text: instructions }] }];
    this.activeResponseId = null;
    this.responsePending = true;
    this.send({
      type: "response.create",
      event_id: responseEventId,
      response: {
        conversation: "none",
        metadata: responseMetadata,
        output_modalities: ["audio"],
        input,
        ...(itemId ? { instructions } : {}),
      },
    });
    let created: RealtimeEvent;
    try {
      created = await this.waitFor(
        (event) => {
          if (event.type !== "response.created") return false;
          const response = event.response as RealtimeEvent | undefined;
          const receivedMetadata = response?.metadata as Record<string, unknown> | undefined;
          return responseMetadataMatches(receivedMetadata, responseMetadata);
        },
        8_000,
        operationEpoch,
      );
    } finally {
      this.responsePending = false;
    }
    const responseId = stringValue(created.response as RealtimeEvent | undefined, "id");
    if (!responseId) throw new Error("RESPONSE_ID_MISSING");
    this.activeResponseId = responseId;
    let transcript = "";
    const transcriptPromise = this.waitFor(
      (event) =>
        event.type === "response.output_audio_transcript.done" && stringValue(event, "response_id") === responseId,
      25_000,
      operationEpoch,
    ).then((event) => {
      transcript = stringValue(event, "transcript");
    });
    const playbackStopped = this.waitFor(
      (event) => event.type === "output_audio_buffer.stopped" && stringValue(event, "response_id") === responseId,
      30_000,
      operationEpoch,
    );
    void transcriptPromise.catch(() => undefined);
    void playbackStopped.catch(() => undefined);
    const done = await this.waitFor(
      (event) => event.type === "response.done" && stringValue(event.response as RealtimeEvent | undefined, "id") === responseId,
      30_000,
      operationEpoch,
    );
    const completedResponse = done.response as RealtimeEvent | undefined;
    if (stringValue(completedResponse, "status") !== "completed") throw new Error("REALTIME_RESPONSE_INCOMPLETE");
    await playbackStopped;
    await transcriptPromise.catch(() => undefined);
    const usage = parseUsage(completedResponse);
    if (this.activeResponseId === responseId) this.activeResponseId = null;
    return { responseId, transcript, ...(usage ? { usage } : {}) } satisfies RealtimeResponse;
  }

  private send(event: Record<string, unknown>) {
    if (!this.channel || this.channel.readyState !== "open") throw new Error("REALTIME_NOT_CONNECTED");
    this.channel.send(JSON.stringify(event));
  }

  private receive(raw: string, incomingGeneration: number) {
    if (!acceptsGeneration(this.generation, incomingGeneration)) return;
    let event: RealtimeEvent;
    try {
      event = JSON.parse(raw) as RealtimeEvent;
    } catch {
      return;
    }
    if (event.type === "input_audio_buffer.committed") {
      const committedItemId = stringValue(event, "item_id");
      if (this.quarantineNextCommit) {
        this.quarantineNextCommit = false;
        if (committedItemId) this.ignoredInputItemIds.add(committedItemId);
        return;
      }
      if (committedItemId && this.ignoredInputItemIds.has(committedItemId)) return;
      this.activeInputItemId = committedItemId || null;
    }
    if (event.type === "conversation.item.input_audio_transcription.delta") {
      const itemId = stringValue(event, "item_id");
      if (itemId && itemId === this.activeInputItemId) {
        this.onPartialTranscript?.(stringValue(event, "delta"), itemId, incomingGeneration);
      }
    }
    if (event.type === "error") this.onError?.("REALTIME_PROVIDER_ERROR");
    for (const waiter of [...this.waiters]) {
      if (waiter.generation === this.generation && waiter.operationEpoch === this.operationEpoch && waiter.predicate(event)) {
        window.clearTimeout(waiter.timeout);
        this.waiters.delete(waiter);
        waiter.resolve(event);
      }
    }
  }

  private waitFor(predicate: Waiter["predicate"], timeoutMs: number, operationEpoch = this.operationEpoch) {
    return new Promise<RealtimeEvent>((resolve, reject) => {
      const waiter: Waiter = {
        predicate,
        resolve,
        reject,
        generation: this.generation,
        operationEpoch,
        timeout: window.setTimeout(() => {
          this.waiters.delete(waiter);
          reject(new Error("REALTIME_TIMEOUT"));
        }, timeoutMs),
      };
      this.waiters.add(waiter);
    });
  }

  private waitForChannel(channel: RTCDataChannel) {
    if (channel.readyState === "open") return Promise.resolve();
    return new Promise<void>((resolve, reject) => {
      const timeout = window.setTimeout(() => reject(new Error("REALTIME_CHANNEL_TIMEOUT")), 10_000);
      channel.addEventListener("open", () => {
        window.clearTimeout(timeout);
        resolve();
      }, { once: true });
      channel.addEventListener("close", () => reject(new Error("REALTIME_CHANNEL_CLOSED")), { once: true });
    });
  }

  private rejectWaiters(error: Error) {
    for (const waiter of this.waiters) {
      window.clearTimeout(waiter.timeout);
      waiter.reject(error);
    }
    this.waiters.clear();
  }

  private beginOperation() {
    this.operationEpoch += 1;
    this.rejectWaiters(new Error("REALTIME_OPERATION_SUPERSEDED"));
    return this.operationEpoch;
  }

  private async ensureMicrophone() {
    if (this.micTrack) return;
    const transceiver = this.audioTransceiver;
    if (!transceiver) throw new Error("REALTIME_NOT_CONNECTED");
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    const micTrack = stream.getAudioTracks()[0];
    if (!micTrack) {
      for (const track of stream.getTracks()) track.stop();
      throw new Error("MICROPHONE_NOT_FOUND");
    }
    micTrack.enabled = false;
    if (this.audioTransceiver !== transceiver || !this.peer) {
      for (const track of stream.getTracks()) track.stop();
      throw new Error("REALTIME_CLOSED");
    }
    await transceiver.sender.replaceTrack(micTrack);
    this.stream = stream;
    this.micTrack = micTrack;
  }
}

export function acceptsGeneration(currentGeneration: number, incomingGeneration: number) {
  return currentGeneration === incomingGeneration;
}

export function responseMetadataMatches(
  received: Record<string, unknown> | undefined,
  expected: Record<string, string>,
) {
  return Object.entries(expected).every(([key, value]) => received?.[key] === value);
}

function eventId(prefix: string) {
  return `${prefix}_${crypto.randomUUID().replaceAll("-", "")}`;
}

function stringValue(value: RealtimeEvent | undefined, key: string) {
  const candidate = value?.[key];
  return typeof candidate === "string" ? candidate : "";
}

function parseUsage(response: RealtimeEvent | undefined): RealtimeUsage | undefined {
  const usage = response?.usage as Record<string, unknown> | undefined;
  if (!usage) return undefined;
  const input = usage.input_token_details as Record<string, unknown> | undefined;
  const output = usage.output_token_details as Record<string, unknown> | undefined;
  const result: RealtimeUsage = {};
  if (typeof input?.text_tokens === "number") result.inputTextTokens = input.text_tokens;
  if (typeof input?.audio_tokens === "number") result.inputAudioTokens = input.audio_tokens;
  if (typeof input?.cached_tokens === "number") result.cachedTokens = input.cached_tokens;
  if (typeof output?.text_tokens === "number") result.outputTextTokens = output.text_tokens;
  if (typeof output?.audio_tokens === "number") result.outputAudioTokens = output.audio_tokens;
  return Object.keys(result).length ? result : undefined;
}

async function responseCode(response: Response, fallback: string) {
  try {
    const body = (await response.json()) as { code?: string };
    return body.code ?? fallback;
  } catch {
    return fallback;
  }
}
