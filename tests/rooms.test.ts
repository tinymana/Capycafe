import { beforeEach, describe, expect, it } from 'vitest';
import { RECIPES } from '../shared/data';
import { PROTOCOL_VERSION, type RoomView, type ServerMsg } from '../shared/protocol';
import { BLEND_MS, type GameAction } from '../shared/rules';
import { STARTER_STOCK, patienceFor } from '../shared/shop';
import { RoomManager, type Conn } from '../server/rooms';

class FakeConn implements Conn {
  inbox: ServerMsg[] = [];
  constructor(
    public id: string,
    public ip = '1.1.1.1',
  ) {}
  send(msg: ServerMsg) {
    this.inbox.push(msg);
  }
  last<T extends ServerMsg['t']>(t: T): Extract<ServerMsg, { t: T }> | undefined {
    for (let i = this.inbox.length - 1; i >= 0; i--) if (this.inbox[i].t === t) return this.inbox[i] as never;
    return undefined;
  }
  room(): RoomView {
    return this.last('room')!.room;
  }
}

let clock = 1_000_000;
let rooms: RoomManager;
let seq = 0;
const v = PROTOCOL_VERSION;

beforeEach(() => {
  clock = 1_000_000;
  seq = 0;
  let r = 0.1;
  rooms = new RoomManager({
    now: () => clock,
    random: () => (r = (r * 9301 + 0.49297) % 1),
    randomToken: () => `tok${++seq}`.padEnd(16, 'x'),
    pauseMs: 30_000,
  });
});

function setup() {
  const host = new FakeConn('h');
  const guest = new FakeConn('g', '2.2.2.2');
  rooms.handle(host, { t: 'create', v, decor: { stools: 'stools-coral', counter: 'counter-mango' } });
  const code = host.last('welcome')!.code;
  rooms.handle(guest, { t: 'join', v, code: code.toLowerCase() });
  return { host, guest, code };
}

let actSeq = 0;
function act(conn: FakeConn, action: GameAction, id = `a${++actSeq}`) {
  rooms.handle(conn, { t: 'act', id, action });
  return conn.last('ack')!;
}

describe('rooms', () => {
  it('creates a room with a short code and a private token, then seats a guest', () => {
    const { host, guest, code } = setup();
    const welcome = host.last('welcome')!;
    expect(code).toMatch(/^[A-Z]{4}$/);
    expect(welcome.token).not.toContain(code);
    expect(guest.last('welcome')!.seat).toBe(1);
    const view = host.room();
    expect(view.players.map((p) => p.station)).toEqual(['blender', 'counter']);
    expect(view.decor).toEqual({ stools: 'stools-coral', counter: 'counter-mango' });
  });

  it('rejects a third player and unknown codes', () => {
    const { code } = setup();
    const third = new FakeConn('t', '3.3.3.3');
    rooms.handle(third, { t: 'join', v, code });
    expect(third.last('error')!.code).toBe('room-full');
    rooms.handle(third, { t: 'join', v, code: 'ZZZZ' });
    expect(third.last('error')!.code).toBe('room-not-found');
  });

  it('rate-limits repeated invalid join attempts per IP', () => {
    const probe = new FakeConn('p', '9.9.9.9');
    for (let i = 0; i < 8; i++) rooms.handle(probe, { t: 'join', v, code: 'QQQQ' });
    rooms.handle(probe, { t: 'join', v, code: 'QQQQ' });
    expect(probe.last('error')!.code).toBe('rate-limited');
    clock += 61_000;
    rooms.tick();
    rooms.handle(probe, { t: 'join', v, code: 'QQQQ' });
    expect(probe.last('error')!.code).toBe('room-not-found');
  });

  it('only the host can start, and only with two players on different stations', () => {
    const { host, guest } = setup();
    rooms.handle(guest, { t: 'start', decor: {} });
    expect(guest.last('error')!.code).toBe('not-host');
    rooms.handle(guest, { t: 'station', station: 'blender' });
    expect(guest.last('error')!.code).toBe('station-taken');
    rooms.handle(guest, { t: 'swap' });
    expect(host.room().players.map((p) => p.station)).toEqual(['counter', 'blender']);
    rooms.handle(host, { t: 'start', decor: { counter: 'counter-berry' } });
    expect(host.room().phase).toBe('playing');
    expect(guest.room().decor.counter).toBe('counter-berry');
    expect(guest.room().shift!.orders).toHaveLength(1); // guided first order
  });

  it('applies moves authoritatively, enforces stations and keeps both screens in sync', () => {
    const { host, guest } = setup();
    rooms.handle(host, { t: 'start', decor: {} });
    const order = host.room().shift!.orders[0];
    expect(act(host, { type: 'greet', orderId: order.id }).ok).toBe(false); // host is on the blender
    expect(act(guest, { type: 'greet', orderId: order.id }).ok).toBe(true);
    expect(host.room().shift!.orders[0].status).toBe('ordered');
    expect(host.last('events')!.events).toContainEqual({ type: 'greeted', orderId: order.id });
  });

  it('treats a retried action id as the same action', () => {
    const { host, guest } = setup();
    rooms.handle(host, { t: 'start', decor: {} });
    const order = host.room().shift!.orders[0];
    act(guest, { type: 'greet', orderId: order.id });
    act(host, { type: 'toggleIngredient', ingredient: 'strawberry' }, 'same-id');
    const rev = host.room().shift!.rev;
    // Retrying the same id (e.g. after a reconnect) must not toggle strawberry back out.
    const ack = act(host, { type: 'toggleIngredient', ingredient: 'strawberry' }, 'same-id');
    expect(ack.ok).toBe(true);
    expect(host.room().shift!.rev).toBe(rev);
    expect(host.room().shift!.blender.ingredients).toEqual(['strawberry']);
  });

  it('plays a full co-op shift and both players see the same payout', () => {
    const { host, guest } = setup();
    rooms.handle(host, { t: 'start', decor: {} });
    for (let i = 0; i < 6; i++) {
      const shift = host.room().shift!;
      const order = shift.orders.find((o) => o.status !== 'served')!;
      if (order.status === 'arriving') act(guest, { type: 'greet', orderId: order.id });
      act(host, { type: 'selectOrder', orderId: order.id });
      for (const ing of RECIPES[order.recipeId].ingredients) act(host, { type: 'toggleIngredient', ingredient: ing });
      expect(act(host, { type: 'blend' }).ok).toBe(true);
      clock += BLEND_MS;
      const drink = host.room().shift!.tray.find((d) => d.orderId === order.id)!;
      expect(act(guest, { type: 'serve', drinkId: drink.id, orderId: order.id }).ok).toBe(true);
    }
    const hv = host.room();
    const gv = guest.room();
    expect(hv.phase).toBe('results');
    expect(hv.shift!.payout).toEqual(gv.shift!.payout);
    expect(hv.shift!.payout!.completed).toBe(6);
    expect(hv.shift!.payout!.payoutId).toContain(hv.code);
    // Play again → back to the lobby, swap, and a new shift gets a new payout id.
    rooms.handle(guest, { t: 'again' });
    rooms.handle(host, { t: 'swap' });
    rooms.handle(host, { t: 'start', decor: {} });
    expect(host.room().shift!.shiftId).not.toBe(hv.shift!.shiftId);
    expect(host.room().shift!.orders).toHaveLength(2); // not guided the second time
  });

  it('pauses for a disconnect and resumes from a snapshot with the private token', () => {
    const { host, guest } = setup();
    rooms.handle(host, { t: 'start', decor: {} });
    const order = host.room().shift!.orders[0];
    act(guest, { type: 'greet', orderId: order.id });
    const token = guest.last('welcome')!.token;
    rooms.disconnect(guest);
    expect(host.room().paused).toMatchObject({ seat: 1 });
    expect(host.room().players[1].connected).toBe(false);
    expect(act(host, { type: 'toggleIngredient', ingredient: 'ice' }).ok).toBe(false);

    const back = new FakeConn('g2', '2.2.2.2');
    clock += 10_000;
    rooms.handle(back, { t: 'resume', v, token });
    expect(back.last('welcome')!.seat).toBe(1);
    const snap = back.room();
    expect(snap.paused).toBeNull();
    expect(snap.shift!.orders[0].status).toBe('ordered'); // accepted action kept
    expect(act(host, { type: 'toggleIngredient', ingredient: 'ice' }).ok).toBe(true);
  });

  it('ends the shift early with a payout if the partner does not return in time', () => {
    const { host, guest } = setup();
    rooms.handle(host, { t: 'start', decor: {} });
    rooms.disconnect(guest);
    clock += 31_000;
    rooms.tick();
    const closed = host.last('closed')!;
    expect(closed.reason).toBe('partner-timeout');
    expect(closed.payout).toMatchObject({ early: true, completed: 0 });
    expect(rooms.roomCount).toBe(0);
    const late = new FakeConn('late', '2.2.2.2');
    rooms.handle(late, { t: 'resume', v, token: guest.last('welcome')!.token });
    expect(late.last('error')!.code).toBe('room-not-found');
  });

  it('tells the partner when someone leaves mid-shift', () => {
    const { host, guest } = setup();
    rooms.handle(host, { t: 'start', decor: {} });
    rooms.handle(guest, { t: 'leave' });
    expect(host.last('closed')!.reason).toBe('partner-left');
  });

  it('a guest leaving the lobby frees the seat; the host leaving closes the room', () => {
    const { host, guest, code } = setup();
    rooms.handle(guest, { t: 'leave' });
    expect(host.room().players).toHaveLength(1);
    const other = new FakeConn('o', '4.4.4.4');
    rooms.handle(other, { t: 'join', v, code });
    expect(other.last('welcome')!.seat).toBe(1);
    rooms.handle(host, { t: 'leave' });
    expect(other.last('closed')!.reason).toBe('host-left');
  });

  it('expires idle rooms and forgets empty ones', () => {
    const { host, guest } = setup();
    clock += 20 * 60_000;
    rooms.tick();
    expect(host.last('closed')!.reason).toBe('expired');
    expect(guest.last('closed')!.reason).toBe('expired');

    const lonely = new FakeConn('l');
    rooms.handle(lonely, { t: 'create', v, decor: {} });
    rooms.disconnect(lonely);
    clock += 2 * 60_000;
    rooms.tick();
    expect(rooms.roomCount).toBe(0);
  });

  it('a second window with the same token replaces the first', () => {
    const { host } = setup();
    const token = host.last('welcome')!.token;
    const tab2 = new FakeConn('h2');
    rooms.handle(tab2, { t: 'resume', v, token });
    expect(host.last('error')!.code).toBe('session-replaced');
    expect(tab2.room().you).toBe(0);
  });

  it('rejects clients from an older protocol', () => {
    const c = new FakeConn('x');
    rooms.handle(c, { t: 'create', v: 0, decor: {} });
    expect(c.last('error')!.code).toBe('version-mismatch');
  });

  it('runs a shop-mode shift: host picks the mode, the server clock makes impatient customers leave', () => {
    const { host, guest } = setup();
    rooms.handle(guest, { t: 'mode', mode: 'shop' });
    expect(guest.last('error')!.code).toBe('not-host');
    rooms.handle(host, { t: 'mode', mode: 'shop' });
    expect(guest.room().mode).toBe('shop');
    rooms.handle(host, { t: 'start', decor: {}, shop: { name: [2, 3, 4], day: 3, stock: { ...STARTER_STOCK, ice: 999 } } });
    const shift = host.room().shift!;
    expect(shift.mode).toBe('shop');
    expect(shift.day).toBe(3);
    expect(shift.stock!.ice).toBe(60); // clamped
    expect(guest.room().shopName).toEqual([2, 3, 4]);
    const first = shift.orders[0];
    expect(first.deadline).toBe(clock + patienceFor(3));
    clock = first.deadline!;
    rooms.tickShifts();
    expect(host.last('events')!.events).toContainEqual({ type: 'left', orderId: first.id, customerId: first.customerId });
    expect(guest.room().shift!.orders[0].status).toBe('left');
  });

  it('freezes customer patience while a partner reconnects', () => {
    const { host, guest } = setup();
    rooms.handle(host, { t: 'mode', mode: 'shop' });
    rooms.handle(host, { t: 'start', decor: {}, shop: { name: null, day: 1, stock: STARTER_STOCK } });
    const deadline = host.room().shift!.orders[0].deadline!;
    const token = guest.last('welcome')!.token;
    rooms.disconnect(guest);
    clock += 20_000;
    rooms.tickShifts(); // paused: nothing happens
    expect(host.room().shift!.orders[0].status).toBe('arriving');
    rooms.handle(new FakeConn('g2', '2.2.2.2'), { t: 'resume', v, token });
    expect(host.room().shift!.orders[0].deadline).toBe(deadline + 20_000);
  });
});

