// Integration test over real WebSockets: create, join, play, drop the connection, reconnect.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { PROTOCOL_VERSION, type ClientMsg, type ServerMsg } from '../shared/protocol';
import { startServer } from '../server/index';

let server: ReturnType<typeof startServer>;
let url = '';

beforeAll(async () => {
  server = startServer({ port: 0, quiet: true, pauseMs: 5000 });
  url = `ws://127.0.0.1:${await server.ready}`;
});
afterAll(async () => {
  await server.stop();
});

class Client {
  ws: WebSocket;
  msgs: ServerMsg[] = [];
  private waiters: Array<() => void> = [];
  constructor() {
    this.ws = new WebSocket(url);
    this.ws.on('message', (d) => {
      this.msgs.push(JSON.parse(d.toString()));
      this.waiters.splice(0).forEach((w) => w());
    });
  }
  open() {
    return new Promise<void>((r) => this.ws.once('open', () => r()));
  }
  send(m: ClientMsg) {
    this.ws.send(JSON.stringify(m));
  }
  async waitFor<T extends ServerMsg['t']>(
    t: T,
    pred: (m: Extract<ServerMsg, { t: T }>) => boolean = () => true,
  ): Promise<Extract<ServerMsg, { t: T }>> {
    const deadline = Date.now() + 3000;
    for (;;) {
      const found = this.msgs.find((m) => m.t === t && pred(m as never));
      if (found) {
        this.msgs.splice(this.msgs.indexOf(found), 1);
        return found as never;
      }
      if (Date.now() > deadline) throw new Error(`timed out waiting for ${t}`);
      await new Promise<void>((r) => {
        this.waiters.push(r);
        setTimeout(r, 100);
      });
    }
  }
  close() {
    this.ws.close();
  }
}

describe('room service over WebSockets', () => {
  it('answers health checks', async () => {
    const res = await fetch(url.replace('ws', 'http') + '/healthz');
    expect(await res.json()).toMatchObject({ ok: true });
  });

  it('syncs state between two clients and survives a reconnect', async () => {
    const host = new Client();
    const guest = new Client();
    await Promise.all([host.open(), guest.open()]);
    host.send({ t: 'create', v: PROTOCOL_VERSION, decor: {} });
    const { code } = await host.waitFor('welcome');
    guest.send({ t: 'join', v: PROTOCOL_VERSION, code });
    const { token } = await guest.waitFor('welcome');
    await host.waitFor('room', (m) => m.room.players.length === 2);
    host.send({ t: 'start', decor: {} });
    const playing = await guest.waitFor('room', (m) => m.room.phase === 'playing');
    const orderId = playing.room.shift!.orders[0].id;

    guest.send({ t: 'act', id: 'g1', action: { type: 'greet', orderId } });
    expect((await guest.waitFor('ack', (m) => m.id === 'g1')).ok).toBe(true);
    await host.waitFor('room', (m) => m.room.shift?.orders[0].status === 'ordered');

    // Drop the guest's socket: the host sees a pause.
    guest.close();
    await host.waitFor('room', (m) => !!m.room.paused);

    // Reconnect with the private token and get the current snapshot.
    const again = new Client();
    await again.open();
    again.send({ t: 'resume', v: PROTOCOL_VERSION, token });
    await again.waitFor('welcome');
    const snap = await again.waitFor('room');
    expect(snap.room.shift!.orders[0].status).toBe('ordered');
    await host.waitFor('room', (m) => m.room.paused === null);

    // Retrying an already-accepted action id is harmless.
    again.send({ t: 'act', id: 'g1', action: { type: 'greet', orderId } });
    expect((await again.waitFor('ack', (m) => m.id === 'g1')).ok).toBe(true);

    host.close();
    again.close();
  });

  it('reports an unknown resume token as a closed room', async () => {
    const c = new Client();
    await c.open();
    c.send({ t: 'resume', v: PROTOCOL_VERSION, token: 'not-a-real-token' });
    expect((await c.waitFor('error')).code).toBe('room-not-found');
    c.close();
  });
});
