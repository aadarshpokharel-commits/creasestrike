import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import tls from 'node:tls';
import { fileURLToPath } from 'node:url';
import { createCertificate, type Certificate } from './certificate.js';

const DEFAULT_FILE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../.cert/local.json');

/** Keeps the same certificate while this computer's addresses stay the same, so a phone is only warned once. */
function loadCertificate(names: string[], file: string): Certificate {
  try {
    const saved = JSON.parse(fs.readFileSync(file, 'utf8')) as Certificate;
    if (saved.expires > Date.now() + 7 * 86_400_000 && names.every((n) => saved.names.includes(n))) return saved;
  } catch { /* none yet */ }
  const made = createCertificate(names);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(made), { mode: 0o600 });
  return made;
}

/**
 * Opens an HTTPS port that hands everything to the ordinary one. It works below HTTP, so pages, WebSockets and live
 * reload all pass through unchanged.
 */
export function startSecureDoor(o: { port: number; host: string; target: number; names: string[]; file?: string }): Promise<number> {
  return new Promise((resolve, reject) => {
    const { key, cert } = loadCertificate(o.names, o.file ?? DEFAULT_FILE);
    const server = tls.createServer({ key, cert, ALPNProtocols: ['http/1.1'] }, (outside) => {
      outside.setNoDelay(true);
      // "localhost" and not 127.0.0.1: Vite may listen on either family
      const inside = net.connect({ port: o.target, host: 'localhost' });
      inside.setNoDelay(true);
      const close = () => { outside.destroy(); inside.destroy(); };
      outside.on('error', close).on('close', close);
      inside.on('error', close).on('close', close);
      outside.pipe(inside).pipe(outside);
    });
    server.on('tlsClientError', () => { /* a phone that has not accepted the certificate yet */ });
    server.once('error', reject);
    server.listen(o.port, o.host, () => resolve(o.port));
  });
}
