import { createClient } from '@redis/client';

/** What separate copies of the server use to share news and memory. */
export interface Bus {
  /** Resolves to how many copies were listening. */
  publish(channel: string, message: string): Promise<number>;
  subscribe(channel: string, on: (message: string) => void): Promise<void>;
  unsubscribe(channel: string): Promise<void>;
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlMs: number): Promise<void>;
  addTo(key: string, field: string, value: string): Promise<void>;
  dropFrom(key: string, fields: string[]): Promise<void>;
  allOf(key: string): Promise<string[]>;
  close(): Promise<void>;
}

export async function connectRedis(url: string): Promise<Bus> {
  const main = createClient({ url });
  const ears = main.duplicate(); // a connection that listens can do nothing else
  for (const c of [main, ears]) c.on('error', (err: Error) => console.warn(`[CreaseStrike Server] Redis: ${err.message}`));
  await Promise.all([main.connect(), ears.connect()]);
  return {
    publish: (channel, message) => main.publish(channel, message),
    subscribe: async (channel, on) => { await ears.subscribe(channel, on); },
    unsubscribe: async (channel) => { await ears.unsubscribe(channel); },
    get: (key) => main.get(key),
    set: async (key, value, ttlMs) => { await main.set(key, value, { expiration: { type: 'PX', value: Math.max(1000, Math.round(ttlMs)) } }); },
    addTo: async (key, field, value) => { await main.hSet(key, field, value); },
    dropFrom: async (key, fields) => { if (fields.length) await main.hDel(key, fields); },
    allOf: (key) => main.hVals(key),
    close: async () => { await Promise.all([main.close(), ears.close()]); },
  };
}
