import { describe, expect, it } from "vitest";
import { createInitialState, reduceGame, type GameState } from "../src/game/state";

function thinkingState(): GameState {
  let state = createInitialState({ clientSessionId: crypto.randomUUID(), roundId: crypto.randomUUID() });
  state = reduceGame(state, { type: "CONSENTED", runtimeMode: "local", answerMode: "text", accessibilityTime: false });
  state = reduceGame(state, { type: "SESSION_READY", generation: 1 });
  return reduceGame(state, { type: "PROMPT_DONE" });
}

describe("game state machine", () => {
  it("completes exactly three rounds and reaches summary", () => {
    let state = thinkingState();
    for (let round = 0; round < 3; round += 1) {
      state = reduceGame(state, { type: "START_TEXT" });
      state = reduceGame(state, { type: "SUBMIT_TEXT", transcript: `回答${round + 1}` });
      state = reduceGame(state, { type: "MODERATION_ALLOWED" });
      state = reduceGame(state, { type: "RESPONSE_DONE", reaction: `反応${round + 1}` });
      state = reduceGame(state, { type: "NEXT_ROUND" });
      if (round < 2) state = reduceGame(state, { type: "PROMPT_DONE" });
    }
    expect(state.phase).toBe("summary");
    expect(state.results).toHaveLength(3);
    expect(state.results.map((result) => result.transcript)).toEqual(["回答1", "回答2", "回答3"]);
  });

  it("allows one retry without duplicating the round result", () => {
    let state = thinkingState();
    state = reduceGame(state, { type: "START_TEXT" });
    state = reduceGame(state, { type: "SUBMIT_TEXT", transcript: "最初" });
    state = reduceGame(state, { type: "MODERATION_ALLOWED" });
    state = reduceGame(state, { type: "RESPONSE_DONE", reaction: "反応" });
    state = reduceGame(state, { type: "RETRY_ROUND" });
    expect(state.phase).toBe("thinking");
    expect(state.attemptNo).toBe(2);
    expect(state.results).toHaveLength(0);
    expect(reduceGame(state, { type: "RETRY_ROUND" })).toEqual(state);
  });

  it("restores the intended phase after a recoverable error", () => {
    let state = thinkingState();
    state = reduceGame(state, { type: "FAIL", code: "NETWORK", returnPhase: "thinking" });
    state = reduceGame(state, { type: "RECOVER" });
    expect(state.phase).toBe("thinking");
    expect(state.errorCode).toBeUndefined();
  });

  it("cancels an in-flight answer without consuming the retry", () => {
    let state = thinkingState();
    state = reduceGame(state, { type: "SET_ANSWER_MODE", mode: "voice" });
    state = reduceGame(state, { type: "START_CAPTURE" });
    state = reduceGame(state, { type: "CANCEL_ROUND" });
    expect(state.phase).toBe("thinking");
    expect(state.attemptNo).toBe(1);
    expect(state.results).toHaveLength(0);
  });

  it("purges answer content when the session ends", () => {
    let state = thinkingState();
    state = reduceGame(state, { type: "START_TEXT" });
    state = reduceGame(state, { type: "SUBMIT_TEXT", transcript: "消える回答" });
    state = reduceGame(state, { type: "MODERATION_ALLOWED" });
    state = reduceGame(state, { type: "RESPONSE_DONE", reaction: "消える反応" });
    state = reduceGame(state, { type: "END" });
    expect(state.phase).toBe("ended");
    expect(state.results).toEqual([]);
    expect(state.transcript).toBe("");
    expect(state.roundId).toBe("");
  });
});
