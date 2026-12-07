// Capy Café room service: a small Node WebSocket server.
//
//   PORT              port to listen on (default 8787)
//   ALLOWED_ORIGINS   comma-separated list of page origins allowed to connect,
//                     e.g. "https://tinymana.github.io,http://localhost:5173".
//                     Leave empty to allow any origin (fine for local play).
//   TRUST_PROXY       "1" to read the client IP from X-Forwarded-For (behind Render, Fly, etc.)

import { createServer, type IncomingMessage } from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';
import type { ClientMsg, ServerMsg } from '../shared/protocol';
import { RoomManager, type Conn } from './rooms';

export interface StartOptions {
  port?: number;
  allowedOrigins?: string[];
  trustProxy?: boolean;
  pauseMs?: number;
  quiet?: boolean;
}

const MAX_MESSAGE_BYTES = 4096;
const BUCKET_SIZE = 40;
const BUCKET_REFILL_PER_SEC = 20;

export function startServer(options: StartOptions = {}) {
  const log = options.quiet ? () => {} : (m: string) => console.log(`[rooms] ${m}`);
  const rooms = new RoomManager({ pauseMs: options.pauseMs, log });
  const allowed = (options.allowedOrigins ?? []).filter(Boolean);
  let nextId = 1;

  const http = createServer((req, res) => {
    if (req.url === '/healthz' || req.url === '/') {
      res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
      res.end(JSON.stringify({ ok: true, service: 'capy-cafe-rooms', rooms: rooms.roomCount }));
      return;
    }
    res.writeHead(404).end();
  });

  const wss = new WebSocketServer({
    server: http,
    maxPayload: MAX_MESSAGE_BYTES,
    verifyClient: ({ origin }: { origin: string }) => allowed.length === 0 || allowed.includes(origin),
  });

  const clientIp = (req: IncomingMessage) => {
    if (options.trustProxy) {
      const fwd = req.headers['x-forwarded-for'];
      const first = (Array.isArray(fwd) ? fwd[0] : fwd)?.split(',')[0]?.trim();
      if (first) return first;
    }
    return req.socket.remoteAddress ?? 'unknown';
  };

  wss.on('connection', (ws: WebSocket, req: IncomingMessage) => {
    const conn: Conn = {
      id: `c${nextId++}`,
      ip: clientIp(req),
      send(msg: ServerMsg) {
        if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
      },
    };
    let tokens = BUCKET_SIZE;
    let last = Date.now();
    let alive = true;
    ws.on('pong', () => (alive = true));
    const heartbeat = setInterval(() => {
      if (!alive) return ws.terminate();
      alive = false;
      ws.ping();
    }, 15_000);

    ws.on('message', (data) => {
      const now = Date.now();
      tokens = Math.min(BUCKET_SIZE, tokens + ((now - last) / 1000) * BUCKET_REFILL_PER_SEC);
      last = now;
      if (tokens < 1) return conn.send({ t: 'error', code: 'rate-limited', message: 'Whoa, slow down a little!' });
      tokens -= 1;
      let msg: ClientMsg;
      try {
        msg = JSON.parse(data.toString());
      } catch {
        return conn.send({ t: 'error', code: 'bad-request', message: 'That message did not make sense.' });
      }
      try {
        rooms.handle(conn, msg);
      } catch (err) {
        log(`error handling message: ${(err as Error).stack ?? err}`);
        conn.send({ t: 'error', code: 'bad-request', message: 'Something went wrong with that move.' });
      }
    });
    ws.on('close', () => {
      clearInterval(heartbeat);
      rooms.disconnect(conn);
    });
    ws.on('error', () => ws.terminate());
  });

  const ticker = setInterval(() => rooms.tick(), 1000);
  const shiftTicker = setInterval(() => rooms.tickShifts(), 250);

  const ready = new Promise<number>((resolve) => {
    http.listen(options.port ?? 8787, () => {
      const addr = http.address();
      const port = typeof addr === 'object' && addr ? addr.port : options.port ?? 8787;
      log(`listening on :${port}${allowed.length ? ` (origins: ${allowed.join(', ')})` : ''}`);
      resolve(port);
    });
  });

  async function stop() {
    clearInterval(ticker);
    clearInterval(shiftTicker);
    rooms.shutdown();
    for (const client of wss.clients) client.terminate();
    await new Promise<void>((r) => wss.close(() => r()));
    await new Promise<void>((r) => http.close(() => r()));
  }

  return { ready, stop, rooms };
}

const isMain = (() => {
  try {
    const entry = process.argv[1] ?? '';
    return /server[\\/](index\.ts|dist[\\/]index\.js)$/.test(entry);
  } catch {
    return false;
  }
})();

if (isMain) {
  const server = startServer({
    port: Number(process.env.PORT ?? 8787),
    allowedOrigins: (process.env.ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()),
    trustProxy: process.env.TRUST_PROXY === '1',
    pauseMs: process.env.PAUSE_MS ? Number(process.env.PAUSE_MS) : undefined,
  });
  const shutdown = () => {
    console.log('[rooms] shutting down');
    server.stop().finally(() => process.exit(0));
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}
