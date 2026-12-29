import type { GameMode, LeaderboardAggregate, LeaderboardEntry } from '@creasestrike/shared';
import { SERVER_URL } from './serverUrl';

export interface NetworkInfoResponse {
  primaryIp: string;
  lanIps: string[];
  hostname: string;
  publicUrl: string | null;
  serverPort: number;
  clientDevPort: number;
  /** Where phones can reach the game over HTTPS, or null if that could not be opened. */
  securePort: number | null;
}

export async function fetchNetworkInfo(): Promise<NetworkInfoResponse | null> {
  try {
    const res = await fetch(SERVER_URL + '/api/network-info');
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

export interface ControllerAddress { url: string; /** Motion sensors only work when true. */ secure: boolean; addresses: string[]; address: string }

/** Where the phone should go. Phones share their motion sensors only with HTTPS pages. */
export async function findController(sessionId: string, preferred?: string): Promise<ControllerAddress> {
  const page = `/controller?session=${encodeURIComponent(sessionId)}`;
  const fixed = (base: string): ControllerAddress => ({ url: base.trim().replace(/\/+$/, '') + page, secure: /^https:/i.test(base.trim()), addresses: [], address: '' });
  const override = import.meta.env.VITE_CONTROLLER_BASE_URL as string | undefined;
  if (override?.trim()) return fixed(override);
  const { origin, hostname, protocol, port } = window.location;
  const net = await fetchNetworkInfo();
  if (net?.publicUrl) return fixed(net.publicUrl);
  const here = hostname === 'localhost' || hostname === '127.0.0.1';
  const lan = net?.lanIps ?? [];
  const address = preferred && lan.includes(preferred) ? preferred : here ? lan[0] : hostname;
  if (!address) return fixed(origin);
  const addresses = here || lan.includes(hostname) ? lan : [];
  if (protocol === 'https:' && !here) return { url: origin + page, secure: true, addresses: [], address };
  if (net?.securePort) return { url: `https://${address}:${net.securePort}${page}`, secure: true, addresses, address };
  return { url: `${protocol}//${address}${port ? `:${port}` : ''}${page}`, secure: false, addresses, address };
}

export async function fetchLeaderboardData(
  mode?: GameMode,
): Promise<{ entries: LeaderboardEntry[]; players: LeaderboardAggregate[] }> {
  try {
    const q = mode ? `?mode=${encodeURIComponent(mode)}` : '';
    const res = await fetch(`${SERVER_URL}/api/leaderboard${q}`);
    if (!res.ok) return { entries: [], players: [] };
    const data = await res.json();
    return {
      entries: Array.isArray(data.entries) ? data.entries : [],
      players: Array.isArray(data.players) ? data.players : [],
    };
  } catch {
    return { entries: [], players: [] };
  }
}

export async function submitLeaderboardEntry(payload: {
  playerName: string;
  mode: GameMode;
  runs: number;
  wickets: number;
  balls: number;
  fours: number;
  sixes: number;
  bestDistance: number;
}): Promise<LeaderboardEntry | null> {
  try {
    const res = await fetch(SERVER_URL + '/api/leaderboard', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data.entry ?? null;
  } catch {
    return null;
  }
}
