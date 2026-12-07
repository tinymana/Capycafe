// Where is the co-op room service? Checked in this order:
//   1. ?server=wss://... in the page URL (remembered for this tab; handy for testing)
//   2. roomServerUrl in config.json next to index.html (edit it after deploying, no rebuild)
//   3. VITE_ROOM_SERVER_URL at build time
//   4. In `npm run dev` only: ws://<this host>:8787

export interface RoomServerConfig {
  url: string | null;
  source: 'query' | 'config.json' | 'build' | 'dev-default' | 'none';
  problem?: 'unconfigured' | 'insecure' | 'invalid';
}

const TAB_KEY = 'capycafe.serverOverride';

function validate(url: string, source: RoomServerConfig['source']): RoomServerConfig {
  if (!/^wss?:\/\/[^\s]+$/i.test(url)) return { url: null, source, problem: 'invalid' };
  if (location.protocol === 'https:' && url.toLowerCase().startsWith('ws://')) {
    return { url: null, source, problem: 'insecure' };
  }
  return { url, source };
}

export async function resolveRoomServer(): Promise<RoomServerConfig> {
  const params = new URLSearchParams(location.search);
  const fromQuery = params.get('server');
  if (fromQuery) {
    try {
      sessionStorage.setItem(TAB_KEY, fromQuery);
    } catch {
      /* ignore */
    }
    return validate(fromQuery, 'query');
  }
  try {
    const remembered = sessionStorage.getItem(TAB_KEY);
    if (remembered) return validate(remembered, 'query');
  } catch {
    /* ignore */
  }
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}config.json`, { cache: 'no-store' });
    if (res.ok) {
      const json = (await res.json()) as { roomServerUrl?: unknown };
      if (typeof json.roomServerUrl === 'string' && json.roomServerUrl.trim()) {
        return validate(json.roomServerUrl.trim(), 'config.json');
      }
    }
  } catch {
    /* no config.json — fine */
  }
  const built = import.meta.env.VITE_ROOM_SERVER_URL as string | undefined;
  if (built && built.trim()) return validate(built.trim(), 'build');
  if (import.meta.env.DEV) return validate(`ws://${location.hostname}:8787`, 'dev-default');
  return { url: null, source: 'none', problem: 'unconfigured' };
}
