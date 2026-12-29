import type { TypedClientSocket } from './socketClient';

/**
 * Some hosts close every connection after a few minutes. This replaces the connection early, at a quiet moment, so the
 * cut never lands in the middle of a ball.
 */
export class ConnectionRenewal {
  private since = performance.now();
  private limit = 0;
  private sessionId = '';
  private timer: number | undefined;
  private asking = false;
  /** True from letting go of the old connection until the new one is up. */
  active = false;

  /** `share` is how much of the limit may pass before renewing. The two devices differ so they do not both go at once. */
  constructor(private socket: TypedClientSocket, private share: number) {
    socket.on('connect', () => { this.since = performance.now(); this.active = false; });
  }

  /** Call with the server's reply after pairing. */
  arm(sessionId: string, maxConnectionMs?: number): void {
    window.clearTimeout(this.timer);
    this.sessionId = sessionId;
    this.limit = maxConnectionMs ?? 0;
    // No quiet moment came: renewing on purpose is still gentler than being cut off
    if (this.limit) this.timer = window.setTimeout(() => this.renew(), Math.max(1000, this.limit * (this.share + 0.25) - (performance.now() - this.since)));
  }

  /** Nothing is happening just now. */
  quiet(): void {
    if (this.limit && this.socket.connected && performance.now() - this.since > this.limit * this.share) this.renew();
  }

  stop(): void { window.clearTimeout(this.timer); }

  private renew(): void {
    window.clearTimeout(this.timer);
    if (!this.socket.connected || this.asking) return;
    this.asking = true;
    // Wait until the server has understood. A goodbye sent straight after would overtake the message
    this.socket.timeout(1000).emit('renewing', { sessionId: this.sessionId }, () => {
      this.asking = false;
      if (!this.socket.connected) return;
      this.active = true;
      this.socket.disconnect().connect();
    });
  }
}
