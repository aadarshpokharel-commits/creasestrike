import net from 'node:net';
import type { AddressInfo } from 'node:net';

/** Just enough of a Redis server to test against the real client. Not Redis itself: limits and latency differ. */
export async function startMiniRedis(delayMs = 0) {
  const data = new Map<string, { value: string; until: number }>();
  const hashes = new Map<string, Map<string, string>>();
  const ears = new Map<string, Set<net.Socket>>();
  const three = new WeakSet<net.Socket>();
  const counts: Record<string, number> = {};
  const bulk = (s: string | null) => (s === null ? '$-1\r\n' : `$${Buffer.byteLength(s)}\r\n${s}\r\n`);
  const list = (c: net.Socket, items: string[], push = false) => `${push && three.has(c) ? '>' : '*'}${items.length}\r\n${items.join('')}`;

  function reply(c: net.Socket, args: string[]): string {
    const [cmd, key, ...rest] = args;
    const name = cmd.toUpperCase();
    counts[name] = (counts[name] ?? 0) + 1;
    switch (name) {
      case 'HELLO': {
        if (key === '3') three.add(c);
        const pairs = [bulk('server'), bulk('redis'), bulk('version'), bulk('7.4.0'), bulk('proto'), `:${key ?? 2}\r\n`];
        return three.has(c) ? `%3\r\n${pairs.join('')}` : `*6\r\n${pairs.join('')}`;
      }
      case 'PING': return '+PONG\r\n';
      case 'CLIENT': return key.toUpperCase() === 'SETINFO' ? '+OK\r\n' : '-ERR unknown subcommand\r\n';
      case 'GET': { const e = data.get(key); return bulk(e && e.until > Date.now() ? e.value : null); }
      case 'SET': data.set(key, { value: rest[0], until: rest[1]?.toUpperCase() === 'PX' ? Date.now() + Number(rest[2]) : Infinity }); return '+OK\r\n';
      case 'HSET': { const h = hashes.get(key) ?? new Map(); hashes.set(key, h.set(rest[0], rest[1])); return ':1\r\n'; }
      case 'HDEL': rest.forEach((f) => hashes.get(key)?.delete(f)); return `:${rest.length}\r\n`;
      case 'HVALS': return list(c, [...(hashes.get(key)?.values() ?? [])].map(bulk));
      case 'SUBSCRIBE': return [key, ...rest].map((ch) => {
        ears.set(ch, (ears.get(ch) ?? new Set()).add(c));
        return list(c, [bulk('subscribe'), bulk(ch), ':1\r\n'], true);
      }).join('');
      case 'UNSUBSCRIBE': return [key, ...rest].map((ch) => { ears.get(ch)?.delete(c); return list(c, [bulk('unsubscribe'), bulk(ch), ':0\r\n'], true); }).join('');
      case 'PUBLISH': {
        const to = ears.get(key) ?? new Set();
        to.forEach((s) => s.write(list(s, [bulk('message'), bulk(key), bulk(rest[0])], true)));
        return `:${to.size}\r\n`;
      }
      default: return `-ERR unknown command '${name}'\r\n`;
    }
  }

  const server = net.createServer((c) => {
    let buf = Buffer.alloc(0);
    c.on('error', () => c.destroy());
    c.on('close', () => ears.forEach((s) => s.delete(c)));
    c.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      for (;;) {
        let at = 0;
        const line = () => { const end = buf.indexOf('\r\n', at); if (end < 0) return null; const s = buf.toString('utf8', at, end); at = end + 2; return s; };
        const head = line();
        if (head === null) return;
        const args: string[] = [];
        for (let i = 0; i < Number(head.slice(1)); i++) {
          const size = line();
          if (size === null) return;
          const n = Number(size.slice(1));
          if (buf.length < at + n + 2) return;
          args.push(buf.toString('utf8', at, at + n));
          at += n + 2;
        }
        buf = buf.subarray(at);
        if (delayMs) setTimeout(() => c.writable && c.write(reply(c, args)), delayMs); else c.write(reply(c, args));
      }
    });
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  return { url: `redis://127.0.0.1:${(server.address() as AddressInfo).port}`, counts, close: () => new Promise<void>((ok) => { server.close(() => ok()); }) };
}
