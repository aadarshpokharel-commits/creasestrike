import type { DirectSignal } from '@creasestrike/shared';

export interface DirectMessage { event: string; payload: unknown }
type Signal = Omit<DirectSignal, 'sessionId'>;

/** No answer for this long means the link is dead, even if the browser has not noticed, ms. */
const QUIET_MS = 7000;
const RETRY_MS = 6000;
const TRIES = 4;

/**
 * A direct connection between the phone and the game page, so strokes need not travel to a distant server and back. The
 * server only introduces the two. It needs both on the same network, because no outside address service is used; when it
 * cannot be made, everything goes through the server as before.
 */
export class DirectLink {
  private pc: RTCPeerConnection | null = null;
  private channel: RTCDataChannel | null = null;
  private attempt = 0;
  private tries = 0;
  private early: RTCIceCandidateInit[] = [];
  private retry: number | undefined;
  private heardAt = 0;
  private wasOpen = false;

  constructor(
    private signal: (s: Signal) => void,
    private onMessage: (m: DirectMessage) => void,
    private onChange: (open: boolean) => void = () => {},
  ) {}

  get open(): boolean { return this.channel?.readyState === 'open' && performance.now() - this.heardAt < QUIET_MS; }

  /** The game page starts it, once a phone is there. A link that is already working stays. */
  start(): void {
    if (typeof RTCPeerConnection === 'undefined') return;
    this.tries = 0;
    if (!this.open) { void this.offer(); return; }
    // If the phone's page was reloaded, the old link only looks alive. That shows once it has been silent for a while
    this.again(QUIET_MS + 500);
  }

  private again(ms: number): void {
    window.clearTimeout(this.retry);
    this.retry = window.setTimeout(() => { if (!this.open) void this.offer(); }, ms);
  }

  private async offer(): Promise<void> {
    if (++this.tries > TRIES) return;
    const attempt = Date.now();
    const pc = this.fresh(attempt);
    this.use(pc.createDataChannel('bat'));
    try {
      await pc.setLocalDescription(await pc.createOffer());
      if (attempt === this.attempt) this.signal({ kind: 'offer', attempt, data: JSON.stringify(pc.localDescription) });
    } catch { /* tried again below */ }
    if (attempt === this.attempt) this.again(RETRY_MS);
  }

  async receive(s: Signal): Promise<void> {
    if (typeof RTCPeerConnection === 'undefined') return;
    try {
      const data = JSON.parse(s.data);
      if (s.kind === 'offer') {
        const pc = this.fresh(s.attempt);
        pc.ondatachannel = (e) => this.use(e.channel);
        await pc.setRemoteDescription(data);
        await pc.setLocalDescription(await pc.createAnswer());
        if (s.attempt === this.attempt) this.signal({ kind: 'answer', attempt: s.attempt, data: JSON.stringify(pc.localDescription) });
      } else if (s.attempt !== this.attempt || !this.pc) return;
      else if (s.kind === 'answer') await this.pc.setRemoteDescription(data);
      else if (this.pc.remoteDescription) await this.pc.addIceCandidate(data);
      else { this.early.push(data); return; }
      for (const c of this.early.splice(0)) await this.pc!.addIceCandidate(c);
    } catch { /* the server carries everything instead */ }
  }

  /** `probe` tries even a link that has gone quiet, to find out whether it still works. */
  send(event: string, payload: unknown, probe = false): boolean {
    if (!(probe ? this.channel?.readyState === 'open' : this.open) || this.channel!.bufferedAmount > 60_000) return false;
    try { this.channel!.send(JSON.stringify({ event, payload })); return true; } catch { return false; }
  }

  close(): void {
    window.clearTimeout(this.retry);
    this.attempt = 0;
    this.early = [];
    this.channel?.close();
    this.pc?.close();
    this.channel = this.pc = null;
    this.changed();
  }

  private fresh(attempt: number): RTCPeerConnection {
    this.close();
    this.attempt = attempt;
    const pc = this.pc = new RTCPeerConnection();
    pc.onicecandidate = (e) => { if (e.candidate && attempt === this.attempt) this.signal({ kind: 'ice', attempt, data: JSON.stringify(e.candidate) }); };
    pc.onconnectionstatechange = () => {
      if (pc !== this.pc || pc.connectionState !== 'failed') return;
      const mine = this.tries > 0; // only the side that made the offer tries again
      this.close();
      if (mine) this.again(RETRY_MS);
    };
    return pc;
  }

  private use(channel: RTCDataChannel): void {
    this.channel = channel;
    channel.onopen = () => { this.heardAt = performance.now(); this.changed(); };
    channel.onclose = () => { if (channel === this.channel) { this.channel = null; this.changed(); } };
    channel.onmessage = (e) => {
      if (channel !== this.channel || typeof e.data !== 'string' || e.data.length > 100_000) return;
      this.heardAt = performance.now();
      try {
        const m = JSON.parse(e.data);
        if (m && typeof m.event === 'string') this.onMessage(m);
      } catch { /* not ours */ }
    };
  }

  private changed(): void {
    if (this.open === this.wasOpen) return;
    this.wasOpen = this.open;
    this.onChange(this.wasOpen);
  }
}
