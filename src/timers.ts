export function remainingSeconds(deadlineMs: number, nowMs: number) {
  return Math.max(0, Math.ceil((deadlineMs - nowMs) / 1000));
}

export class DeadlineTimer {
  private interval: number | null = null;
  private deadline = 0;

  start(durationMs: number, onTick: (seconds: number) => void, onExpire: () => void) {
    this.clear();
    this.deadline = performance.now() + durationMs;
    const tick = () => {
      const seconds = remainingSeconds(this.deadline, performance.now());
      onTick(seconds);
      if (seconds === 0) {
        this.clear();
        onExpire();
      }
    };
    tick();
    this.interval = window.setInterval(tick, 250);
  }

  clear() {
    if (this.interval !== null) window.clearInterval(this.interval);
    this.interval = null;
    this.deadline = 0;
  }
}
