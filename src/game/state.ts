import type { AnswerMode, RuntimeMode, TopicId } from "../../shared/contracts";

export type Phase =
  | "consent"
  | "connecting"
  | "presenting_prompt"
  | "thinking"
  | "capturing"
  | "transcribing"
  | "composing_text"
  | "moderating"
  | "reacting"
  | "round_complete"
  | "summary"
  | "recoverable_error"
  | "ended";

export interface RoundResult {
  roundId: string;
  topicId: TopicId;
  attemptNo: 1 | 2;
  transcript: string;
  reaction: string;
  skipped: boolean;
  blocked: boolean;
  stopped: boolean;
}

export interface GameState {
  phase: Phase;
  returnPhase?: Exclude<Phase, "recoverable_error">;
  runtimeMode: RuntimeMode;
  answerMode: AnswerMode;
  accessibilityTime: boolean;
  connectionGeneration: number;
  clientSessionId: string;
  roundIndex: number;
  roundId: string;
  attemptNo: 1 | 2;
  transcript: string;
  partialTranscript: string;
  reaction: string;
  results: RoundResult[];
  errorCode?: string;
}

export type GameEvent =
  | { type: "CONSENTED"; runtimeMode: RuntimeMode; answerMode: AnswerMode; accessibilityTime: boolean }
  | { type: "SESSION_READY"; generation: number }
  | { type: "PROMPT_DONE" }
  | { type: "SET_ANSWER_MODE"; mode: AnswerMode }
  | { type: "START_CAPTURE" }
  | { type: "STOP_CAPTURE" }
  | { type: "CANCEL_ROUND" }
  | { type: "TRANSCRIPT_PARTIAL"; transcript: string }
  | { type: "TRANSCRIPT_READY"; transcript: string }
  | { type: "START_TEXT" }
  | { type: "SUBMIT_TEXT"; transcript: string }
  | { type: "MODERATION_ALLOWED" }
  | { type: "MODERATION_REJECTED"; blocked: boolean }
  | { type: "RESPONSE_DONE"; reaction: string; stopped?: boolean }
  | { type: "SKIP_ROUND" }
  | { type: "RETRY_ROUND" }
  | { type: "NEXT_ROUND" }
  | { type: "FAIL"; code: string; returnPhase: Exclude<Phase, "recoverable_error"> }
  | { type: "RECOVER" }
  | { type: "SWITCH_RUNTIME"; runtimeMode: RuntimeMode; phase: "presenting_prompt" | "thinking" }
  | { type: "END" }
  | { type: "RESET"; clientSessionId: string; roundId: string };

export function createInitialState(ids: { clientSessionId: string; roundId: string }): GameState {
  return {
    phase: "consent",
    runtimeMode: "local",
    answerMode: "voice",
    accessibilityTime: false,
    connectionGeneration: 0,
    clientSessionId: ids.clientSessionId,
    roundIndex: 0,
    roundId: ids.roundId,
    attemptNo: 1,
    transcript: "",
    partialTranscript: "",
    reaction: "",
    results: [],
  };
}

function finishRound(state: GameState, values: Partial<RoundResult>): GameState {
  const topicId = (["remote-meeting", "future-fridge", "cat-manager"] as const)[state.roundIndex];
  if (!topicId) return state;
  const result: RoundResult = {
    roundId: state.roundId,
    topicId,
    attemptNo: state.attemptNo,
    transcript: state.transcript,
    reaction: state.reaction,
    skipped: false,
    blocked: false,
    stopped: false,
    ...values,
  };
  return { ...state, phase: "round_complete", results: [...state.results, result] };
}

export function reduceGame(state: GameState, event: GameEvent): GameState {
  switch (event.type) {
    case "CONSENTED":
      if (state.phase !== "consent") return state;
      return {
        ...state,
        phase: "connecting",
        runtimeMode: event.runtimeMode,
        answerMode: event.answerMode,
        accessibilityTime: event.accessibilityTime,
      };
    case "SESSION_READY":
      if (state.phase !== "connecting") return state;
      return { ...state, phase: "presenting_prompt", connectionGeneration: event.generation };
    case "PROMPT_DONE":
      return state.phase === "presenting_prompt" ? { ...state, phase: "thinking" } : state;
    case "SET_ANSWER_MODE":
      return state.phase === "thinking" || state.phase === "recoverable_error"
        ? { ...state, answerMode: event.mode }
        : state;
    case "START_CAPTURE":
      return state.phase === "thinking" && state.answerMode === "voice"
        ? { ...state, phase: "capturing", transcript: "", partialTranscript: "", reaction: "" }
        : state;
    case "STOP_CAPTURE":
      return state.phase === "capturing" ? { ...state, phase: "transcribing" } : state;
    case "CANCEL_ROUND":
      return ["capturing", "transcribing", "composing_text", "moderating", "reacting"].includes(state.phase)
        ? {
            ...state,
            phase: "thinking",
            transcript: "",
            partialTranscript: "",
            reaction: "",
          }
        : state;
    case "TRANSCRIPT_PARTIAL":
      return state.phase === "capturing" || state.phase === "transcribing"
        ? { ...state, partialTranscript: event.transcript }
        : state;
    case "TRANSCRIPT_READY":
      return state.phase === "transcribing"
        ? { ...state, phase: "moderating", transcript: event.transcript, partialTranscript: "" }
        : state;
    case "START_TEXT":
      return state.phase === "thinking"
        ? { ...state, phase: "composing_text", answerMode: "text", transcript: "", reaction: "" }
        : state;
    case "SUBMIT_TEXT":
      return state.phase === "composing_text" && event.transcript.trim()
        ? { ...state, phase: "moderating", transcript: event.transcript.trim() }
        : state;
    case "MODERATION_ALLOWED":
      return state.phase === "moderating" ? { ...state, phase: "reacting" } : state;
    case "MODERATION_REJECTED":
      return state.phase === "moderating"
        ? finishRound(state, { blocked: event.blocked, skipped: true })
        : state;
    case "RESPONSE_DONE":
      return state.phase === "reacting"
        ? finishRound(
            { ...state, reaction: event.reaction },
            { reaction: event.reaction, stopped: event.stopped ?? false },
          )
        : state;
    case "SKIP_ROUND":
      return ["presenting_prompt", "thinking", "capturing", "transcribing", "composing_text", "moderating", "recoverable_error"].includes(
        state.phase,
      )
        ? finishRound(state, { transcript: "", reaction: "", skipped: true })
        : state;
    case "RETRY_ROUND":
      return state.phase === "round_complete" && state.attemptNo === 1
        ? {
            ...state,
            phase: "thinking",
            attemptNo: 2,
            transcript: "",
            partialTranscript: "",
            reaction: "",
            results: state.results.slice(0, -1),
          }
        : state;
    case "NEXT_ROUND": {
      if (state.phase !== "round_complete") return state;
      if (state.roundIndex >= 2) return { ...state, phase: "summary" };
      return {
        ...state,
        phase: "presenting_prompt",
        roundIndex: state.roundIndex + 1,
        roundId: crypto.randomUUID(),
        attemptNo: 1,
        transcript: "",
        partialTranscript: "",
        reaction: "",
      };
    }
    case "FAIL":
      return state.phase === "ended"
        ? state
        : { ...state, phase: "recoverable_error", returnPhase: event.returnPhase, errorCode: event.code };
    case "RECOVER":
      if (state.phase !== "recoverable_error" || !state.returnPhase) return state;
      return withoutRecoveryFields({ ...state, phase: state.returnPhase });
    case "SWITCH_RUNTIME":
      return state.phase === "recoverable_error"
        ? withoutRecoveryFields({ ...state, runtimeMode: event.runtimeMode, phase: event.phase })
        : state;
    case "END":
      return withoutRecoveryFields({
        ...state,
        phase: "ended",
        roundId: "",
        transcript: "",
        partialTranscript: "",
        reaction: "",
        results: [],
      });
    case "RESET":
      return createInitialState(event);
  }
}

function withoutRecoveryFields(state: GameState): GameState {
  const clean = { ...state };
  delete clean.returnPhase;
  delete clean.errorCode;
  return clean;
}
