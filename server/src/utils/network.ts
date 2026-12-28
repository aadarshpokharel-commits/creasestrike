import os from 'node:os';

export interface NetworkInfo {
  primaryIp: string;
  lanIps: string[];
  hostname: string;
  publicUrl: string | null;
}

export function getLanIps(): string[] {
  const interfaces = os.networkInterfaces();
  const ips: string[] = [];

  for (const name of Object.keys(interfaces)) {
    const nets = interfaces[name];
    if (!nets) continue;
    for (const net of nets) {
      if (net.family === 'IPv4' && !net.internal) {
        ips.push(net.address);
      }
    }
  }

  // Prefer typical private LAN ranges (192.168.x.x, 10.x.x.x)
  ips.sort((a, b) => {
    const score = (ip: string) =>
      ip.startsWith('192.168.') ? 0 : ip.startsWith('10.') ? 1 : ip.startsWith('172.') ? 2 : 3;
    return score(a) - score(b);
  });

  return ips;
}

export function getNetworkInfo(): NetworkInfo {
  const lanIps = getLanIps();
  return {
    primaryIp: lanIps[0] ?? 'localhost',
    lanIps,
    hostname: os.hostname(),
    publicUrl: process.env.PUBLIC_URL?.trim() || null,
  };
}
