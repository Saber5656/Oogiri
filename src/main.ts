import "./styles.css";
import { TOPICS, type ModerationResponse } from "../shared/contracts";
import { AttemptLedger, type AttemptIdentity } from "./game/ledger";
import { createInitialState, reduceGame, type GameEvent, type GameState } from "./game/state";
import { LocalVoice, localReaction } from "./local-voice";
import { RealtimeVoice, type RealtimeUsage } from "./realtime";
import { DeadlineTimer } from "./timers";

interface AppDependencies {
  local?: LocalVoice;
  realtime?: RealtimeVoice;
  fetcher?: typeof fetch;
}

export class OogiriApp {
  private state = createInitialState({ clientSessionId: crypto.randomUUID(), roundId: crypto.randomUUID() });
  private readonly local: LocalVoice;
  private readonly realtime: RealtimeVoice;
  private readonly fetcher: typeof fetch;
  private readonly ledger = new AttemptLedger();
  private activeAttempt: AttemptIdentity | null = null;
  private readonly captureTimer = new DeadlineTimer();
  private pendingLocalTranscript: Promise<string> | null = null;
  private providerItemId: string | null = null;
  private sessionTimeout: number | null = null;
  private summaryTimeout: number | null = null;
  private secondsLeft = 0;
  private partial = "";
  private destroyed = false;
  private muted = false;
  private stoppingRecording = false;
  private outputStopped = false;

  constructor(private readonly root: HTMLDivElement, dependencies: AppDependencies = {}) {
    this.local = dependencies.local ?? new LocalVoice();
    this.realtime = dependencies.realtime ?? new RealtimeVoice();
    this.fetcher = dependencies.fetcher ?? fetch.bind(globalThis);
    this.realtime.onPartialTranscript = (delta, itemId, generation) => {
      const identity = this.identity();
      if (generation !== identity.connectionGeneration) return;
      const record = this.ledger.current(identity);
      if (!record) return;
      if (!record.providerItemId) this.ledger.update(identity, { providerItemId: itemId, transcriptStatus: "pending" });
      if (!this.ledger.accepts(identity, { providerItemId: itemId })) return;
      this.partial += delta;
      this.dispatch({ type: "TRANSCRIPT_PARTIAL", transcript: this.partial });
    };
    this.realtime.onError = (code) => {
      if (!["consent", "ended", "summary", "recoverable_error"].includes(this.state.phase)) {
        this.fail(code, this.safeReturnPhase());
      }
    };
    window.addEventListener("beforeunload", () => void this.teardown());
    window.addEventListener("pagehide", () => void this.endForPageLifecycle());
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden" && ["capturing", "transcribing", "reacting"].includes(this.state.phase)) {
        void this.endForPageLifecycle();
      }
    });
    this.render();
  }

  private dispatch(event: GameEvent) {
    this.state = reduceGame(this.state, event);
    this.render();
  }

  private render() {
    const topic = TOPICS[this.state.roundIndex];
    const progress = Math.min(this.state.roundIndex + 1, 3);
    this.root.innerHTML = `
      <main class="shell">
        <header class="brandbar">
          <a class="brand" href="#" data-action="home" aria-label="最初からやり直す">声ボケ道場</a>
          <div class="header-actions"><button data-action="mute" aria-pressed="${this.muted}">${this.muted ? "音声を再開" : "ミュート"}</button><span class="privacy-pill">回答はアプリに保存しません</span></div>
        </header>
        <section class="stage" aria-live="polite">
          <div class="progress" aria-label="進行状況">
            <span>3問一本勝負</span>
            <div class="progress-dots">${[1, 2, 3].map((value) => `<i class="${value <= progress && this.state.phase !== "consent" ? "active" : ""}"></i>`).join("")}</div>
          </div>
          <div id="screen"></div>
        </section>
        <footer>マイク送信は回答中だけ有効です。音声・回答文はアプリに保存せず、セッション終了時に画面とメモリから破棄します。</footer>
      </main>`;
    const screen = this.root.querySelector<HTMLDivElement>("#screen");
    if (!screen) return;

    if (this.state.phase === "consent") this.renderConsent(screen);
    else if (this.state.phase === "summary") this.renderSummary(screen);
    else if (this.state.phase === "ended") this.renderEnded(screen);
    else if (this.state.phase === "recoverable_error") this.renderError(screen);
    else this.renderRound(screen, topic?.text ?? "");
    this.bindActions();
  }

  private renderConsent(screen: HTMLDivElement) {
    const voiceSupported = this.local.recognitionSupported;
    screen.innerHTML = `
      <div class="hero card">
        <p class="eyebrow">ひとりで、声で、3分。</p>
        <h1>考えすぎる前に<br><em>声でボケよう。</em></h1>
        <p class="lead">AI司会が3つのお題を読み上げ、あなたの回答に短くリアクションします。採点もランキングもありません。</p>
        <div class="choice-grid">
          <label class="choice selected"><input type="radio" name="runtime" value="local" checked><strong>すぐ試す</strong><span>Web Speechを使用。回答文はOpenAIへ送りません</span></label>
          <label class="choice"><input type="radio" name="runtime" value="realtime"><strong>OpenAI Live</strong><span>自然な音声対話。サーバー設定が必要</span></label>
        </div>
        <div class="settings-row">
          <label><input id="text-mode" type="checkbox" ${voiceSupported ? "" : "checked"}> 文字入力から始める</label>
          <label><input id="long-time" type="checkbox"> 回答時間を30秒にする</label>
        </div>
        ${voiceSupported ? "" : '<p class="notice">このブラウザはローカル音声認識に未対応です。文字入力で遊べます。</p>'}
        <button class="primary jumbo" data-action="start">はじめる <span>→</span></button>
        <details><summary>マイクとデータの扱い</summary><p>文字入力ではマイクを要求しません。音声回答を選んだ場合だけブラウザの許可を求めます。録音や回答文はアプリに保存しません。「すぐ試す」の音声認識はブラウザ提供機能で、ブラウザによって外部認識サービスが使われる場合があります。回答文の安全確認はアプリサーバー内で行い、OpenAIへ送りません。「OpenAI Live」では音声と回答文をOpenAIへ送ります。</p></details>
      </div>`;
  }

  private renderRound(screen: HTMLDivElement, topic: string) {
    const busy = ["connecting", "presenting_prompt", "transcribing", "moderating", "reacting"].includes(this.state.phase);
    screen.innerHTML = `
      <div class="round-head"><span>第 ${this.state.roundIndex + 1} 問</span><small>${TOPICS[this.state.roundIndex]?.category ?? ""}</small></div>
      <article class="topic-card"><p>お題</p><h1 id="topic"></h1></article>
      <div class="answer-panel">
        <p class="status" id="status">${this.statusText()}</p>
        <p class="timer ${this.secondsLeft <= 5 && this.secondsLeft > 0 ? "urgent" : ""}">${this.secondsLeft > 0 ? `${this.secondsLeft}秒` : ""}</p>
        <blockquote id="transcript" class="transcript ${this.state.transcript || this.state.partialTranscript ? "visible" : ""}"></blockquote>
        <blockquote id="reaction" class="reaction ${this.state.reaction ? "visible" : ""}"></blockquote>
        ${this.roundControls(busy)}
      </div>
      <div class="quiet-actions">
        ${this.state.phase === "reacting" ? '<button data-action="stop-output">読み上げを止める</button>' : ""}
        ${["capturing", "transcribing", "moderating", "reacting"].includes(this.state.phase) ? '<button data-action="cancel">回答を取り消す</button>' : ""}
        ${["presenting_prompt", "thinking", "composing_text", "recoverable_error"].includes(this.state.phase) ? '<button data-action="skip">このお題をスキップ</button>' : ""}
        <button data-action="end">ここで終了</button>
      </div>`;
    setText(screen, "#topic", topic);
    setText(screen, "#transcript", this.state.transcript || this.state.partialTranscript);
    setText(screen, "#reaction", this.state.reaction);
  }

  private roundControls(busy: boolean) {
    if (this.state.phase === "thinking") {
      if (this.state.answerMode === "text") {
        return '<button class="primary" data-action="open-text">回答を書く</button><button class="secondary" data-action="voice-mode">声で答える</button>';
      }
      return '<button class="mic-button" data-action="record"><span>●</span> 押して回答</button><button class="secondary" data-action="open-text">文字で答える</button>';
    }
    if (this.state.phase === "capturing") {
      return '<button class="mic-button recording" data-action="stop-record"><span>■</span> 回答を確定</button>';
    }
    if (this.state.phase === "composing_text") {
      return '<form id="answer-form"><label for="answer">あなたの回答</label><textarea id="answer" maxlength="500" rows="3" autofocus placeholder="ここにボケを入力"></textarea><div class="form-actions"><button class="primary" type="submit">回答する</button><button class="secondary" type="button" data-action="voice-mode">声に戻す</button></div></form>';
    }
    if (this.state.phase === "round_complete") {
      const retry = this.state.attemptNo === 1 && !this.state.results.at(-1)?.blocked;
      const nextLabel = this.state.roundIndex === 2 ? "結果を見る" : "次のお題へ";
      return `<div class="complete-actions">${retry ? '<button class="secondary" data-action="retry">もう一回答える</button>' : ""}<button class="primary" data-action="next">${nextLabel} →</button></div>`;
    }
    return busy ? '<div class="loader" role="status"><i></i><i></i><i></i></div>' : "";
  }

  private renderError(screen: HTMLDivElement) {
    const canFallback = this.state.runtimeMode === "realtime";
    screen.innerHTML = `
      <div class="card error-card"><p class="eyebrow">うまく接続できませんでした</p><h1>一度、立て直しましょう。</h1><p id="error-message"></p>
      <div class="complete-actions"><button class="primary" data-action="recover">もう一度試す</button>${canFallback ? '<button class="secondary" data-action="fallback">ローカル版で続ける</button>' : ""}<button class="secondary" data-action="end">終了する</button></div></div>`;
    setText(screen, "#error-message", errorMessage(this.state.errorCode));
  }

  private renderSummary(screen: HTMLDivElement) {
    const cards = this.state.results.map((result, index) => `
      <li><span>第${index + 1}問</span><strong>${result.skipped ? "スキップ" : escapeText(result.transcript)}</strong><p>${result.reaction ? escapeText(result.reaction) : "—"}</p></li>`).join("");
    screen.innerHTML = `
      <div class="summary card"><p class="eyebrow">3問一本勝負</p><h1>${this.state.results.length === 3 ? "完走しました。" : "今日はここまで。"}</h1><p>点数はつけません。思いついた言葉を声にできたら、それで一本です。</p>
      <ol>${cards || "<li><strong>まだ回答はありません</strong></li>"}</ol>
      ${this.state.results.length ? `<form id="rating-form" class="rating-form"><h2>今回の体験を教えてください</h2>${ratingSelect("fun", "楽しかった")}${ratingSelect("live", "ライブ感があった")}${ratingSelect("replay", "また遊びたい")}${ratingSelect("natural", "AIの反応が自然だった")}<button class="secondary" type="submit">評価を送る</button><p id="rating-status"></p></form>` : ""}
      <div class="complete-actions"><button class="primary jumbo" data-action="restart">もう一度遊ぶ <span>↻</span></button><button class="secondary" data-action="end">回答を消して終了</button></div></div>`;
  }

  private renderEnded(screen: HTMLDivElement) {
    screen.innerHTML = `
      <div class="summary card"><p class="eyebrow">セッション終了</p><h1>回答を破棄しました。</h1><p>録音、文字起こし、回答、リアクションは画面とアプリのメモリから消去しました。</p>
      <button class="primary jumbo" data-action="restart">もう一度遊ぶ <span>↻</span></button></div>`;
  }

  private bindActions() {
    this.root.querySelectorAll<HTMLElement>("[data-action]").forEach((element) => {
      element.addEventListener("click", (event) => {
        event.preventDefault();
        void this.handleAction(element.dataset.action ?? "");
      });
    });
    this.root.querySelector<HTMLFormElement>("#answer-form")?.addEventListener("submit", (event) => {
      event.preventDefault();
      const input = this.root.querySelector<HTMLTextAreaElement>("#answer");
      if (input?.value.trim()) void this.submitText(input.value);
    });
    const ratingForm = this.root.querySelector<HTMLFormElement>("#rating-form");
    ratingForm?.addEventListener("submit", (event) => {
      event.preventDefault();
      void this.submitRating(ratingForm);
    });
  }

  private async handleAction(action: string) {
    if (this.destroyed) return;
    switch (action) {
      case "start":
        await this.start();
        break;
      case "record":
        await this.startRecording();
        break;
      case "stop-record":
        await this.stopRecording();
        break;
      case "open-text":
        this.clearTimer();
        this.dispatch({ type: "START_TEXT" });
        break;
      case "voice-mode":
        if (this.state.phase === "composing_text") this.dispatch({ type: "CANCEL_ROUND" });
        this.dispatch({ type: "SET_ANSWER_MODE", mode: "voice" });
        break;
      case "skip":
        await this.skip();
        break;
      case "cancel":
        await this.cancelRound();
        break;
      case "retry":
        await this.abandonCurrentAttempt();
        this.providerItemId = null;
        this.dispatch({ type: "RETRY_ROUND" });
        break;
      case "next":
        await this.abandonCurrentAttempt();
        this.providerItemId = null;
        this.dispatch({ type: "NEXT_ROUND" });
        if (this.state.phase === "presenting_prompt") await this.presentPrompt();
        else await this.finishSession();
        break;
      case "stop-output":
        await this.stopOutput();
        break;
      case "recover":
        {
          const recoveryPhase = this.state.returnPhase;
          this.dispatch({ type: "RECOVER" });
          if (this.state.phase === "connecting") await this.connect();
          else if (recoveryPhase === "presenting_prompt") await this.presentPrompt();
        }
        break;
      case "fallback":
        await this.fallbackToLocal();
        break;
      case "end":
        await this.finishSession(true);
        break;
      case "mute":
        this.muted = !this.muted;
        this.realtime.setMuted(this.muted);
        if (this.muted) this.local.stopSpeaking();
        this.render();
        break;
      case "home":
      case "restart":
        await this.restart();
        break;
    }
  }

  private async start() {
    const runtime = this.root.querySelector<HTMLInputElement>('input[name="runtime"]:checked')?.value === "realtime" ? "realtime" : "local";
    const answerMode = this.root.querySelector<HTMLInputElement>("#text-mode")?.checked ? "text" : "voice";
    const accessibilityTime = Boolean(this.root.querySelector<HTMLInputElement>("#long-time")?.checked);
    this.dispatch({ type: "CONSENTED", runtimeMode: runtime, answerMode, accessibilityTime });
    await this.connect();
  }

  private async connect() {
    const clientSessionId = this.state.clientSessionId;
    try {
      const generation = this.state.runtimeMode === "realtime"
        ? await this.realtime.connect(this.state.clientSessionId, this.state.answerMode === "voice")
        : this.state.connectionGeneration + 1;
      if (this.state.phase !== "connecting" || this.state.clientSessionId !== clientSessionId) {
        await this.realtime.close();
        return;
      }
      this.dispatch({ type: "SESSION_READY", generation });
      if (this.sessionTimeout === null) {
        this.sessionTimeout = window.setTimeout(() => void this.finishSession(true), 300_000);
      }
      void this.telemetry("session_started");
      await this.presentPrompt();
    } catch (error) {
      this.fail(errorCode(error), "connecting");
    }
  }

  private async presentPrompt() {
    this.clearTimer();
    this.outputStopped = false;
    const topic = TOPICS[this.state.roundIndex];
    if (!topic) return;
    try {
      if (this.state.runtimeMode === "realtime") await this.realtime.presentPrompt(topic.text, this.state.roundId);
      else if (!this.muted) await this.local.speak(topic.text, { rate: 0.95 });
      this.dispatch({ type: "PROMPT_DONE" });
    } catch (error) {
      if (this.outputStopped) return;
      this.fail(errorCode(error), "presenting_prompt");
    }
  }

  private async startRecording() {
    this.clearTimer();
    this.partial = "";
    const topic = TOPICS[this.state.roundIndex];
    if (!topic) return;
    const identity = this.beginAttempt(topic.id);
    this.dispatch({ type: "START_CAPTURE" });
    try {
      if (this.state.runtimeMode === "realtime") await this.realtime.startCapture();
      else this.pendingLocalTranscript = this.local.startListening((transcript) => {
        if (this.state.phase === "capturing") this.dispatch({ type: "TRANSCRIPT_PARTIAL", transcript });
      });
      if (!this.ledger.accepts(identity) || this.state.phase !== "capturing") {
        void this.realtime.cancelCapture();
        return;
      }
      this.startTimer();
    } catch (error) {
      if (!this.ledger.accepts(identity)) return;
      this.fail(errorCode(error), "thinking");
    }
  }

  private async stopRecording() {
    if (this.stoppingRecording || this.state.phase !== "capturing") return;
    this.stoppingRecording = true;
    this.clearTimer();
    this.dispatch({ type: "STOP_CAPTURE" });
    const identity = this.identity();
    this.ledger.update(identity, { transcriptStatus: "pending" });
    try {
      let transcript = "";
      if (this.state.runtimeMode === "realtime") {
        const result = await this.realtime.stopCapture();
        transcript = result.transcript;
        this.providerItemId = result.itemId;
        this.ledger.update(identity, { providerItemId: result.itemId, transcriptStatus: "completed" });
      } else {
        this.local.stopListening();
        transcript = (await this.pendingLocalTranscript) ?? "";
        this.pendingLocalTranscript = null;
      }
      if (!transcript.trim()) throw new Error("EMPTY_TRANSCRIPT");
      if (!this.isCurrent(identity) || !this.ledger.accepts(identity)) return;
      this.ledger.update(identity, { transcriptStatus: "completed" });
      this.dispatch({ type: "TRANSCRIPT_READY", transcript });
      await this.moderateAndReact();
    } catch (error) {
      if (!this.ledger.accepts(identity)) return;
      this.ledger.update(identity, { transcriptStatus: "failed" });
      this.fail(errorCode(error), "thinking");
    } finally {
      this.stoppingRecording = false;
    }
  }

  private async submitText(text: string) {
    const topic = TOPICS[this.state.roundIndex];
    if (!topic) return;
    this.beginAttempt(topic.id);
    this.dispatch({ type: "SUBMIT_TEXT", transcript: text });
    try {
      await this.moderateAndReact();
    } catch (error) {
      if (!this.ledger.accepts(this.identity())) return;
      this.fail(errorCode(error), "composing_text");
    }
  }

  private async moderateAndReact() {
    const identity = this.identity();
    this.ledger.update(identity, { moderationStatus: "pending" });
    const moderation = await this.fetcher("/api/moderation", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        clientSessionId: this.state.clientSessionId,
        roundId: this.state.roundId,
        attemptNo: this.state.attemptNo,
        runtimeMode: this.state.runtimeMode,
        ...(this.providerItemId ? { providerItemId: this.providerItemId } : {}),
        transcript: this.state.transcript,
      }),
    });
    if (!moderation.ok) throw new Error("MODERATION_UNAVAILABLE");
    const decision = (await moderation.json()) as ModerationResponse;
    if (!this.isCurrent(identity) || !this.ledger.accepts(identity)) return;
    if (decision.decision !== "allow") {
      this.ledger.update(identity, { moderationStatus: decision.reasonCode === "UNSAFE" ? "blocked" : "error" });
      if (this.providerItemId && this.state.runtimeMode === "realtime") await this.realtime.deleteItem(this.providerItemId);
      this.dispatch({ type: "MODERATION_REJECTED", blocked: decision.reasonCode === "UNSAFE" });
      return;
    }
    this.ledger.update(identity, { moderationStatus: "allowed" });
    if (this.state.runtimeMode === "realtime" && !this.providerItemId) {
      const createdItemId = await this.realtime.createTextItem(this.state.transcript);
      if (!this.ledger.accepts(identity)) {
        await this.realtime.deleteItem(createdItemId);
        return;
      }
      this.providerItemId = createdItemId;
      this.ledger.update(identity, { providerItemId: createdItemId });
    }
    if (!this.isCurrent(identity) || !this.ledger.accepts(identity, this.providerItemId ? { providerItemId: this.providerItemId } : {})) return;
    this.outputStopped = false;
    this.dispatch({ type: "MODERATION_ALLOWED" });
    const topic = TOPICS[this.state.roundIndex];
    if (!topic) return;
    try {
      const realtimeResult = this.state.runtimeMode === "realtime" && this.providerItemId
        ? await this.realtime.react(topic.text, this.providerItemId, this.state.roundId, this.state.attemptNo)
        : null;
      if (realtimeResult) this.ledger.update(identity, { responseId: realtimeResult.responseId });
      if (!this.isCurrent(identity) || !this.ledger.accepts(identity)) return;
      const reaction = realtimeResult?.transcript ?? localReaction(this.state.transcript, this.state.roundIndex);
      if (this.state.runtimeMode === "local" && !this.muted) await this.local.speak(reaction, { pitch: 1.08 });
      if (this.outputStopped) return;
      this.dispatch({ type: "RESPONSE_DONE", reaction });
      void this.telemetry("round_completed", this.state.roundIndex + 1, undefined, undefined, realtimeResult?.usage);
    } catch (error) {
      if (this.outputStopped) return;
      this.fail(errorCode(error), "reacting");
    }
  }

  private async skip() {
    this.clearTimer();
    if (["presenting_prompt", "reacting"].includes(this.state.phase)) await this.stopOutput();
    else if (this.state.runtimeMode === "realtime") await this.realtime.cancelCapture();
    this.local.abortListening();
    await this.abandonCurrentAttempt();
    this.providerItemId = null;
    this.dispatch({ type: "SKIP_ROUND" });
    void this.telemetry("round_completed", this.state.roundIndex + 1);
  }

  private async cancelRound() {
    this.clearTimer();
    this.outputStopped = true;
    this.local.stopSpeaking();
    this.local.abortListening();
    await this.realtime.abortOperations();
    await this.abandonCurrentAttempt();
    this.providerItemId = null;
    this.dispatch({ type: "CANCEL_ROUND" });
  }

  private async stopOutput() {
    this.outputStopped = true;
    try {
      if (this.state.runtimeMode === "realtime") await this.realtime.stopOutput();
      else this.local.stopSpeaking();
      if (this.state.phase === "reacting") this.dispatch({ type: "RESPONSE_DONE", reaction: "（読み上げを停止しました）", stopped: true });
    } catch (error) {
      if (this.state.phase === "reacting") this.fail(errorCode(error), "thinking");
    }
  }

  private startTimer() {
    this.clearTimer();
    const durationSeconds = this.state.accessibilityTime ? 30 : 15;
    this.captureTimer.start(
      durationSeconds * 1_000,
      (seconds) => {
        this.secondsLeft = seconds;
        this.updateTimerDisplay();
      },
      () => void this.stopRecording(),
    );
  }

  private clearTimer() {
    this.captureTimer.clear();
    this.secondsLeft = 0;
    this.updateTimerDisplay();
  }

  private fail(code: string, returnPhase: Exclude<GameState["phase"], "recoverable_error">) {
    this.clearTimer();
    this.outputStopped = true;
    this.local.stopSpeaking();
    this.local.abortListening();
    const requiresReconnect = this.state.runtimeMode === "realtime" && /(?:REALTIME_|MODERATION_UNAVAILABLE)/u.test(code);
    void this.realtime.abortOperations(requiresReconnect);
    void this.telemetry("session_error", undefined, code);
    const safePhase = requiresReconnect
      ? "connecting"
      : returnPhase === "connecting" || returnPhase === "presenting_prompt"
        ? returnPhase
        : "thinking";
    this.dispatch({ type: "FAIL", code, returnPhase: safePhase });
  }

  private safeReturnPhase(): Exclude<GameState["phase"], "recoverable_error"> {
    return this.state.phase === "connecting" || this.state.phase === "presenting_prompt" ? this.state.phase : "thinking";
  }

  private async fallbackToLocal() {
    await this.realtime.close();
    this.dispatch({ type: "SWITCH_RUNTIME", runtimeMode: "local", phase: "presenting_prompt" });
    await this.presentPrompt();
  }

  private async finishSession(early = false) {
    this.clearTimer();
    if (this.sessionTimeout !== null) window.clearTimeout(this.sessionTimeout);
    this.sessionTimeout = null;
    if (this.summaryTimeout !== null) window.clearTimeout(this.summaryTimeout);
    this.summaryTimeout = null;
    this.outputStopped = true;
    this.local.stopSpeaking();
    this.realtime.abortOperations(true);
    await this.realtime.close();
    this.local.abortListening();
    this.ledger.clear();
    this.activeAttempt = null;
    this.providerItemId = null;
    this.partial = "";
    this.dispatch({ type: early ? "END" : "NEXT_ROUND" });
    if (!early) this.summaryTimeout = window.setTimeout(() => void this.finishSession(true), 120_000);
    void this.telemetry("session_completed");
  }

  private async restart() {
    await this.teardown();
    this.destroyed = false;
    this.state = createInitialState({ clientSessionId: crypto.randomUUID(), roundId: crypto.randomUUID() });
    this.providerItemId = null;
    this.outputStopped = false;
    this.ledger.clear();
    this.activeAttempt = null;
    this.render();
  }

  private async teardown() {
    this.destroyed = true;
    this.clearTimer();
    if (this.sessionTimeout !== null) window.clearTimeout(this.sessionTimeout);
    this.sessionTimeout = null;
    if (this.summaryTimeout !== null) window.clearTimeout(this.summaryTimeout);
    this.summaryTimeout = null;
    this.local.stopSpeaking();
    this.local.abortListening();
    await this.realtime.close();
    this.ledger.clear();
    this.activeAttempt = null;
  }

  private async endForPageLifecycle() {
    if (["consent", "ended"].includes(this.state.phase)) return;
    await this.finishSession(true);
  }

  private async submitRating(form: HTMLFormElement) {
    const data = new FormData(form);
    const rating = (name: string) => Number(data.get(name));
    const ratings = { fun: rating("fun"), live: rating("live"), replay: rating("replay"), natural: rating("natural") };
    if (Object.values(ratings).some((value) => !Number.isInteger(value) || value < 1 || value > 5)) return;
    await this.telemetry("experience_rated", undefined, undefined, ratings);
    setText(form, "#rating-status", "ありがとうございました。回答内容とは紐付けずに集計します。");
    form.querySelectorAll<HTMLSelectElement | HTMLButtonElement>("select, button").forEach((element) => { element.disabled = true; });
  }

  private statusText() {
    const labels: Record<GameState["phase"], string> = {
      consent: "",
      connecting: "音声セッションを準備しています",
      presenting_prompt: "司会がお題を読み上げています",
      thinking: "ひらめいたら、そのままどうぞ",
      capturing: "聞いています。言い終えたら確定してください",
      transcribing: "回答を文字にしています",
      composing_text: "500文字以内で入力してください",
      moderating: "回答を確認しています",
      reacting: "司会のリアクションです",
      round_complete: this.state.results.at(-1)?.blocked ? "この回答は扱えないためスキップしました" : "一本！ 次へ進めます",
      summary: "",
      recoverable_error: "",
      ended: "",
    };
    return labels[this.state.phase];
  }

  private telemetry(event: "session_started" | "round_completed" | "session_completed" | "session_error" | "experience_rated", roundNumber?: number, errorCodeValue?: string, ratings?: Record<string, number>, usage?: RealtimeUsage) {
    return hashId(this.state.clientSessionId).then((clientSessionIdHash) => this.fetcher("/api/telemetry", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        event,
        clientSessionIdHash,
        runtimeMode: this.state.runtimeMode,
        ...(roundNumber ? { roundNumber } : {}),
        ...(errorCodeValue ? { errorCode: errorCodeValue.slice(0, 80) } : {}),
        ...(ratings ? { ratings } : {}),
        ...(usage ? { usage } : {}),
      }),
      keepalive: true,
    })).catch(() => undefined);
  }

  private identity(): AttemptIdentity {
    if (this.activeAttempt && this.activeAttempt.connectionGeneration === this.state.connectionGeneration && this.activeAttempt.roundId === this.state.roundId && this.activeAttempt.attemptNo === this.state.attemptNo) return this.activeAttempt;
    return {
      connectionGeneration: this.state.connectionGeneration,
      roundId: this.state.roundId,
      attemptNo: this.state.attemptNo,
      operationId: "no-active",
    };
  }

  private beginAttempt(topicId: (typeof TOPICS)[number]["id"]) {
    const record = this.ledger.begin({
      connectionGeneration: this.state.connectionGeneration,
      roundId: this.state.roundId,
      attemptNo: this.state.attemptNo,
      topicId,
    });
    this.activeAttempt = record;
    return record;
  }

  private isCurrent(identity: AttemptIdentity) {
    const current = this.identity();
    return current.connectionGeneration === identity.connectionGeneration && current.roundId === identity.roundId && current.attemptNo === identity.attemptNo && current.operationId === identity.operationId;
  }

  private async abandonCurrentAttempt() {
    const identity = this.identity();
    const record = this.ledger.abandon(identity);
    this.activeAttempt = null;
    if (record?.providerItemId && this.state.runtimeMode === "realtime") {
      void this.realtime.deleteItem(record.providerItemId);
    }
  }

  private updateTimerDisplay() {
    const timer = this.root.querySelector<HTMLElement>(".timer");
    if (!timer) return;
    timer.textContent = this.secondsLeft > 0 ? `${this.secondsLeft}秒` : "";
    timer.classList.toggle("urgent", this.secondsLeft > 0 && this.secondsLeft <= 5);
  }
}

function ratingSelect(name: string, label: string) {
  return `<label><span>${label}</span><select name="${name}" required><option value="">選択</option>${[1, 2, 3, 4, 5].map((value) => `<option value="${value}">${value}</option>`).join("")}</select></label>`;
}

function setText(root: HTMLElement, selector: string, value: string) {
  const element = root.querySelector(selector);
  if (element) element.textContent = value;
}

function escapeText(value: string) {
  const span = document.createElement("span");
  span.textContent = value;
  return span.innerHTML;
}

function errorCode(error: unknown) {
  const raw = error instanceof Error ? error.message : "UNKNOWN_ERROR";
  return raw.toUpperCase().replace(/[^A-Z0-9_:-]/gu, "_").slice(0, 80) || "UNKNOWN_ERROR";
}

function errorMessage(code?: string) {
  if (code?.includes("MICROPHONE") || code?.includes("SPEECH_RECOGNITION")) return "マイクを利用できません。ブラウザの許可を確認するか、文字入力を選んでください。";
  if (code?.includes("REALTIME_NOT_CONFIGURED")) return "OpenAI Live がまだ設定されていません。ローカル版ならすぐに続けられます。";
  if (code?.includes("EMPTY")) return "声を聞き取れませんでした。もう一度、少しゆっくり話してみてください。";
  return "通信か音声処理が一時的に止まりました。再試行しても回答内容は保存されません。";
}

async function hashId(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

const app = document.querySelector<HTMLDivElement>("#app");
if (app) new OogiriApp(app);
