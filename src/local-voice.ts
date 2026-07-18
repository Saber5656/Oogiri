interface SpeechRecognitionEventLike extends Event {
  results: ArrayLike<{ 0: { transcript: string }; isFinal: boolean }>;
}

interface SpeechRecognitionErrorEventLike extends Event {
  error: string;
}

interface SpeechRecognitionLike extends EventTarget {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

declare global {
  interface Window {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  }
}

export class LocalVoice {
  private recognition: SpeechRecognitionLike | null = null;
  private transcript = "";
  private resolveTranscript: ((value: string) => void) | null = null;
  private rejectTranscript: ((reason: Error) => void) | null = null;

  get recognitionSupported() {
    return Boolean(window.SpeechRecognition ?? window.webkitSpeechRecognition);
  }

  speak(text: string, options: { rate?: number; pitch?: number } = {}) {
    speechSynthesis.cancel();
    return new Promise<void>((resolve) => {
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = "ja-JP";
      utterance.rate = options.rate ?? 1.05;
      utterance.pitch = options.pitch ?? 1;
      utterance.onend = () => resolve();
      utterance.onerror = () => resolve();
      speechSynthesis.speak(utterance);
    });
  }

  stopSpeaking() {
    speechSynthesis.cancel();
  }

  startListening(onPartial: (transcript: string) => void) {
    const Constructor = window.SpeechRecognition ?? window.webkitSpeechRecognition;
    if (!Constructor) return Promise.reject(new Error("SPEECH_RECOGNITION_UNSUPPORTED"));

    this.abortListening();
    this.transcript = "";
    const recognition = new Constructor();
    recognition.lang = "ja-JP";
    recognition.interimResults = true;
    recognition.continuous = true;
    recognition.maxAlternatives = 1;
    recognition.onresult = (event) => {
      let combined = "";
      for (let index = 0; index < event.results.length; index += 1) {
        combined += event.results[index]?.[0]?.transcript ?? "";
      }
      this.transcript = combined.trim();
      onPartial(this.transcript);
    };
    recognition.onerror = (event) => {
      if (event.error === "aborted") return;
      this.rejectTranscript?.(new Error(`SPEECH_RECOGNITION_${event.error.toUpperCase()}`));
      this.clearResolvers();
    };
    recognition.onend = () => {
      this.resolveTranscript?.(this.transcript);
      this.clearResolvers();
    };
    this.recognition = recognition;
    const result = new Promise<string>((resolve, reject) => {
      this.resolveTranscript = resolve;
      this.rejectTranscript = reject;
    });
    recognition.start();
    return result;
  }

  stopListening() {
    this.recognition?.stop();
  }

  abortListening() {
    this.recognition?.abort();
    this.resolveTranscript?.("");
    this.clearResolvers();
  }

  private clearResolvers() {
    this.recognition = null;
    this.resolveTranscript = null;
    this.rejectTranscript = null;
  }
}

const REACTIONS = [
  "その角度はなかった、急に景色が変わりました。",
  "具体的すぎて、もうその場面しか見えません。",
  "静かにおかしい、あとから効いてくるやつです。",
  "言い切った勢いが強い、司会席まで届きました。",
  "その一語で全部持っていきましたね。",
] as const;

export function localReaction(transcript: string, roundIndex: number) {
  const punctuation = transcript.includes("！") || transcript.includes("!");
  if (punctuation) return "勢いまで込みで完成しています、そのまま走り切りました。";
  const index = (transcript.length + roundIndex * 2) % REACTIONS.length;
  return REACTIONS[index] ?? REACTIONS[0];
}
