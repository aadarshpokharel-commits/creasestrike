import type { TypedClientSocket } from './socketClient';

interface Sample { offset: number; rtt: number; at: number }

/**
 * Lets the phone and the computer agree on the time. Each compares its own steady clock with the server's; the
 * quickest replies are the most trustworthy, because they spent the least time being delayed one way.
 */
export class ServerClock {
  rtt = NaN;
  private offset: number | null = null;
  private samples: Sample[] = [];
  private timer: number | undefined;

  /** Asks the other device instead, when it is reachable directly: its replies are quicker and steadier. */
  private direct: (() => Promise<number>) | null = null;

  constructor(private socket: TypedClientSocket) {}

  askDirectly(ask: (() => Promise<number>) | null): void { this.direct = ask; this.burst(); }

  start(): void {
    this.stop();
    this.burst();
    this.timer = window.setInterval(() => void this.ping(), 5000);
    document.addEventListener('visibilitychange', this.wake);
  }

  stop(): void {
    window.clearInterval(this.timer);
    document.removeEventListener('visibilitychange', this.wake);
  }

  get synced(): boolean { return this.offset !== null; }

  /** performance.now() time to server time, ms. */
  toServer(local: number): number { return local + (this.offset ?? Date.now() - performance.now()); }
  now(): number { return this.toServer(performance.now()); }

  /** Several quick questions: after connecting, and after sleep, when a phone's clock may have stopped. */
  burst(): void {
    this.samples = [];
    for (let i = 0; i < 8; i++) window.setTimeout(() => void this.ping(), i * 130);
  }

  private wake = () => { if (!document.hidden) this.burst(); };

  private async ping(): Promise<void> {
    const { direct } = this;
    if (!direct && !this.socket.connected) return;
    const sent = performance.now();
    let server: number;
    try {
      server = await (direct ? direct() : this.socket.timeout(2000).emitWithAck('time-sync'));
    } catch {
      return;
    }
    const got = performance.now();
    if (direct !== this.direct) return; // the two sources may differ by a few milliseconds
    this.samples.push({ offset: server - (sent + got) / 2, rtt: got - sent, at: got });
    this.samples = this.samples.filter((s) => got - s.at < 90_000).slice(-20);
    const best = [...this.samples].sort((a, b) => a.rtt - b.rtt).slice(0, 3);
    this.offset = best.reduce((n, s) => n + s.offset, 0) / best.length;
    this.rtt = best[0].rtt;
  }
}
