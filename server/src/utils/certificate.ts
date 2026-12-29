import crypto from 'node:crypto';
import net from 'node:net';

/** Just enough DER to write one self-signed certificate, so the game needs no extra package or program for HTTPS. */
const der = (tag: number, ...parts: Buffer[]): Buffer => {
  const body = Buffer.concat(parts);
  const n = body.length;
  const size = n < 128 ? [n] : n < 256 ? [0x81, n] : [0x82, n >> 8, n & 255];
  return Buffer.concat([Buffer.from([tag, ...size]), body]);
};
const seq = (...p: Buffer[]) => der(0x30, ...p);
const oid = (...bytes: number[]) => der(0x06, Buffer.from(bytes));
const utc = (d: Date) => der(0x17, Buffer.from(d.toISOString().replace(/[-:T]/g, '').slice(2, 14) + 'Z'));
const bits = (b: Buffer) => der(0x03, Buffer.from([0]), b);
const extension = (id: Buffer, critical: boolean, value: Buffer) => seq(id, ...(critical ? [der(0x01, Buffer.from([0xff]))] : []), der(0x04, value));

const ECDSA_SHA256 = seq(oid(0x2a, 0x86, 0x48, 0xce, 0x3d, 0x04, 0x03, 0x02));
const DAY = 86_400_000;

export interface Certificate { key: string; cert: string; names: string[]; expires: number }

/** A certificate for this computer's own addresses. Browsers warn about it once, because nobody else vouches for it. */
export function createCertificate(names: string[], now = Date.now()): Certificate {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const expires = now + 365 * DAY;
  const name = seq(der(0x31, seq(oid(0x55, 0x04, 0x03), der(0x0c, Buffer.from('CreaseStrike on this computer')))));
  const alt = names.map((n) => (net.isIPv4(n) ? der(0x87, Buffer.from(n.split('.').map(Number))) : der(0x82, Buffer.from(n))));
  const serial = crypto.randomBytes(16);
  serial[0] = (serial[0] & 0x7f) | 0x40;
  const body = seq(
    der(0xa0, der(0x02, Buffer.from([2]))),
    der(0x02, serial),
    ECDSA_SHA256,
    name,
    seq(utc(new Date(now - DAY)), utc(new Date(expires))),
    name,
    publicKey.export({ type: 'spki', format: 'der' }),
    der(0xa3, seq(
      extension(oid(0x55, 0x1d, 0x13), true, seq()),
      extension(oid(0x55, 0x1d, 0x0f), true, der(0x03, Buffer.from([7, 0x80]))),
      extension(oid(0x55, 0x1d, 0x25), false, seq(oid(0x2b, 0x06, 0x01, 0x05, 0x05, 0x07, 0x03, 0x01))),
      extension(oid(0x55, 0x1d, 0x11), false, seq(...alt)),
    )),
  );
  const signed = seq(body, ECDSA_SHA256, bits(crypto.sign('sha256', body, privateKey)));
  const pem = `-----BEGIN CERTIFICATE-----\n${signed.toString('base64').replace(/(.{64})/g, '$1\n').trimEnd()}\n-----END CERTIFICATE-----\n`;
  return { key: privateKey.export({ type: 'pkcs8', format: 'pem' }) as string, cert: pem, names, expires };
}
