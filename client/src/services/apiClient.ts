import type { GameMode, LeaderboardAggregate, LeaderboardEntry } from '@creasestrike/shared';

export interface NetworkInfoResponse {
  primaryIp: string;
  lanIps: string[];
  hostname: string;
  publicUrl: string | null;
  serverPort: number;
  clientDevPort: number;
}

export async function fetchNetworkInfo(): Promise<NetworkInfoResponse | null> {
  try {
    const res = await fetch('/api/network-info');
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

export async function buildControllerUrl(sessionId: string): Promise<string> {
  const overrideBase = import.meta.env.VITE_CONTROLLER_BASE_URL as string | undefined;
  if (overrideBase && overrideBase.trim()) {
    return `${overrideBase.trim().replace(/\/+$/, '')}/controller?session=${encodeURIComponent(sessionId)}`;
  }

  const origin = window.location.origin;
  const hostname = window.location.hostname;
  const port = window.location.port;

  if (hostname === 'localhost' || hostname === '127.0.0.1') {
    const net = await fetchNetworkInfo();
    if (net?.publicUrl) {
      return `${net.publicUrl.replace(/\/+$/, '')}/controller?session=${encodeURIComponent(sessionId)}`;
    }
    if (net?.primaryIp && net.primaryIp !== 'localhost') {
      const portPart = port ? `:${port}` : '';
      return `${window.location.protocol}//${net.primaryIp}${portPart}/controller?session=${encodeURIComponent(sessionId)}`;
    }
  }

  return `${origin}/controller?session=${encodeURIComponent(sessionId)}`;
}

export async function fetchLeaderboardData(
  mode?: GameMode,
): Promise<{ entries: LeaderboardEntry[]; players: LeaderboardAggregate[] }> {
  try {
    const q = mode ? `?mode=${encodeURIComponent(mode)}` : '';
    const res = await fetch(`/api/leaderboard${q}`);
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
    const res = await fetch('/api/leaderboard', {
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
