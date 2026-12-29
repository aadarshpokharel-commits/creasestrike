/** Where the game server is, without a trailing slash. Empty means the same address as the page, the usual case. */
export const SERVER_URL = ((import.meta.env.VITE_SERVER_URL as string | undefined) ?? '').trim().replace(/\/+$/, '');
