// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OogiriApp } from "../src/main";
import type { LocalVoice } from "../src/local-voice";
import type { RealtimeVoice } from "../src/realtime";

function flush() {
  return new Promise<void>((resolve) => window.setTimeout(resolve, 0));
}

describe("OogiriApp text-only flow", () => {
  beforeEach(() => {
    document.body.innerHTML = '<div id="app"></div>';
  });
  afterEach(() => vi.useRealTimers());

  it("completes three rounds without microphone access or an API key", async () => {
    const local = {
      recognitionSupported: false,
      speak: vi.fn(async () => undefined),
      stopSpeaking: vi.fn(),
      startListening: vi.fn(),
      stopListening: vi.fn(),
      abortListening: vi.fn(),
    } as unknown as LocalVoice;
    const realtime = {
      onPartialTranscript: null,
      onError: null,
      setMuted: vi.fn(),
      close: vi.fn(async () => undefined),
      abortOperations: vi.fn(),
      deleteItem: vi.fn(async () => undefined),
    } as unknown as RealtimeVoice;
    const fetcher = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.endsWith("/api/moderation")) {
        return new Response(JSON.stringify({ decision: "allow", reasonCode: "OK" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(null, { status: 204 });
    }) as unknown as typeof fetch;
    const root = document.querySelector<HTMLDivElement>("#app");
    if (!root) throw new Error("missing root");
    new OogiriApp(root, { local, realtime, fetcher });

    click(root, "start");
    await flush();
    await flush();

    for (let round = 1; round <= 3; round += 1) {
      click(root, "open-text");
      const textarea = root.querySelector<HTMLTextAreaElement>("#answer");
      const form = root.querySelector<HTMLFormElement>("#answer-form");
      if (!textarea || !form) throw new Error(`round ${round} form missing`);
      textarea.value = `テスト回答${round}`;
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await flush();
      await flush();
      expect(root.textContent).toContain("一本！");
      click(root, "next");
      await flush();
      await flush();
    }

    expect(root.textContent).toContain("完走しました");
    expect(root.textContent).toContain("テスト回答1");
    expect(local.startListening).not.toHaveBeenCalled();
    expect(fetcher).toHaveBeenCalledWith(
      "/api/moderation",
      expect.objectContaining({ body: expect.stringContaining('"runtimeMode":"local"') }),
    );
  });

  it("opens Realtime text mode without requesting a microphone track", async () => {
    const local = {
      recognitionSupported: false,
      speak: vi.fn(async () => undefined),
      stopSpeaking: vi.fn(),
      abortListening: vi.fn(),
    } as unknown as LocalVoice;
    const connect = vi.fn(async () => 7);
    const realtime = {
      onPartialTranscript: null,
      onError: null,
      connect,
      presentPrompt: vi.fn(async () => ({ responseId: "prompt", transcript: "お題" })),
      setMuted: vi.fn(),
      close: vi.fn(async () => undefined),
      abortOperations: vi.fn(),
    } as unknown as RealtimeVoice;
    const fetcher = vi.fn(async () => new Response(null, { status: 204 })) as unknown as typeof fetch;
    const root = document.querySelector<HTMLDivElement>("#app");
    if (!root) throw new Error("missing root");
    new OogiriApp(root, { local, realtime, fetcher });
    const realtimeChoice = root.querySelector<HTMLInputElement>('input[name="runtime"][value="realtime"]');
    const textMode = root.querySelector<HTMLInputElement>("#text-mode");
    if (!realtimeChoice || !textMode) throw new Error("settings missing");
    realtimeChoice.checked = true;
    textMode.checked = true;
    click(root, "start");
    await flush();
    await flush();
    expect(connect).toHaveBeenCalledWith(expect.any(String), false);
    click(root, "end");
    await flush();
    expect(root.textContent).toContain("回答を破棄しました");
  });

  it("stops media before showing a provider error", async () => {
    const local = {
      recognitionSupported: false,
      speak: vi.fn(async () => undefined),
      stopSpeaking: vi.fn(),
      abortListening: vi.fn(),
    } as unknown as LocalVoice;
    const runtime = {
      onPartialTranscript: null as RealtimeVoice["onPartialTranscript"],
      onError: null as RealtimeVoice["onError"],
      connect: vi.fn(async () => 2),
      presentPrompt: vi.fn(async () => ({ responseId: "prompt", transcript: "お題" })),
      setMuted: vi.fn(),
      close: vi.fn(async () => undefined),
      abortOperations: vi.fn(),
    };
    const root = document.querySelector<HTMLDivElement>("#app");
    if (!root) throw new Error("missing root");
    new OogiriApp(root, {
      local,
      realtime: runtime as unknown as RealtimeVoice,
      fetcher: vi.fn(async () => new Response(null, { status: 204 })) as unknown as typeof fetch,
    });
    const realtimeChoice = root.querySelector<HTMLInputElement>('input[name="runtime"][value="realtime"]');
    const textMode = root.querySelector<HTMLInputElement>("#text-mode");
    if (!realtimeChoice || !textMode) throw new Error("settings missing");
    realtimeChoice.checked = true;
    textMode.checked = true;
    click(root, "start");
    await flush();
    runtime.onError?.("REALTIME_CHANNEL_ERROR");
    expect(runtime.abortOperations).toHaveBeenCalled();
    expect(local.abortListening).toHaveBeenCalled();
    expect(root.textContent).toContain("うまく接続できませんでした");
    click(root, "recover");
    await flush();
    await flush();
    expect(runtime.connect).toHaveBeenCalledTimes(2);
    click(root, "end");
    await flush();
  });

  it("keeps keyboard focus stable while the capture deadline ticks", async () => {
    vi.useFakeTimers();
    const local = {
      recognitionSupported: true,
      speak: vi.fn(async () => undefined),
      stopSpeaking: vi.fn(),
      startListening: vi.fn(() => new Promise<string>(() => undefined)),
      stopListening: vi.fn(),
      abortListening: vi.fn(),
    } as unknown as LocalVoice;
    const realtime = {
      onPartialTranscript: null,
      onError: null,
      setMuted: vi.fn(),
      close: vi.fn(async () => undefined),
      abortOperations: vi.fn(),
      deleteItem: vi.fn(async () => undefined),
    } as unknown as RealtimeVoice;
    const root = document.querySelector<HTMLDivElement>("#app");
    if (!root) throw new Error("missing root");
    new OogiriApp(root, {
      local,
      realtime,
      fetcher: vi.fn(async () => new Response(null, { status: 204 })) as unknown as typeof fetch,
    });
    click(root, "start");
    await vi.advanceTimersByTimeAsync(0);
    click(root, "record");
    await vi.advanceTimersByTimeAsync(0);
    const stop = root.querySelector<HTMLButtonElement>('[data-action="stop-record"]');
    if (!stop) throw new Error("stop button missing");
    stop.focus();
    vi.advanceTimersByTime(1_100);
    expect(document.activeElement).toBe(stop);
    expect(root.querySelector(".timer")?.textContent).toBe("14秒");
    click(root, "cancel");
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(298_900);
    expect(root.textContent).toContain("回答を破棄しました");
  });

  it("does not complete a stopped reaction until the output buffer is cleared", async () => {
    let clearOutput: (() => void) | undefined;
    let finishReaction: ((value: { responseId: string; transcript: string }) => void) | undefined;
    const local = {
      recognitionSupported: false,
      stopSpeaking: vi.fn(),
      abortListening: vi.fn(),
    } as unknown as LocalVoice;
    const runtime = {
      onPartialTranscript: null,
      onError: null,
      connect: vi.fn(async () => 4),
      presentPrompt: vi.fn(async () => ({ responseId: "prompt", transcript: "お題" })),
      createTextItem: vi.fn(async () => "item-current"),
      react: vi.fn(() => new Promise<{ responseId: string; transcript: string }>((resolve) => { finishReaction = resolve; })),
      stopOutput: vi.fn(() => new Promise<void>((resolve) => { clearOutput = resolve; })),
      setMuted: vi.fn(),
      close: vi.fn(async () => undefined),
      abortOperations: vi.fn(),
      deleteItem: vi.fn(async () => undefined),
    } as unknown as RealtimeVoice;
    const fetcher = vi.fn(async (input: string | URL | Request) => String(input).endsWith("/api/moderation")
      ? new Response(JSON.stringify({ decision: "allow", reasonCode: "OK" }), { status: 200 })
      : new Response(null, { status: 204 })) as unknown as typeof fetch;
    const root = document.querySelector<HTMLDivElement>("#app");
    if (!root) throw new Error("missing root");
    new OogiriApp(root, { local, realtime: runtime, fetcher });
    const realtimeChoice = root.querySelector<HTMLInputElement>('input[name="runtime"][value="realtime"]');
    const textMode = root.querySelector<HTMLInputElement>("#text-mode");
    if (!realtimeChoice || !textMode) throw new Error("settings missing");
    realtimeChoice.checked = true;
    textMode.checked = true;
    click(root, "start");
    await flush();
    click(root, "open-text");
    const textarea = root.querySelector<HTMLTextAreaElement>("#answer");
    const form = root.querySelector<HTMLFormElement>("#answer-form");
    if (!textarea || !form) throw new Error("answer form missing");
    textarea.value = "停止テスト";
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await flush();
    await flush();
    expect(root.textContent).toContain("司会のリアクションです");
    click(root, "stop-output");
    await flush();
    expect(root.textContent).toContain("司会のリアクションです");
    clearOutput?.();
    await flush();
    expect(root.textContent).toContain("一本！");
    finishReaction?.({ responseId: "response-current", transcript: "遅延した反応" });
    await flush();
    click(root, "end");
    await flush();
  });
});

function click(root: HTMLElement, action: string) {
  const element = root.querySelector<HTMLElement>(`[data-action="${action}"]`);
  if (!element) throw new Error(`action not found: ${action}`);
  element.click();
}
