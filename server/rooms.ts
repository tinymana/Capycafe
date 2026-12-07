// Authoritative co-op rooms. Transport-agnostic: the WebSocket layer feeds
// messages in through `handle` / `disconnect` and calls `tick` once a second.

import { sanitizeEquipped, type Equipped } from '../shared/decor';
import {
  CODE_ALPHABET,
  CODE_LENGTH,
  PROTOCOL_VERSION,
  isValidCode,
  normalizeCode,
  type ClientMsg,
  type CloseReason,
  type RoomPhase,
  type RoomView,
  type Seat,
  type ServerErrorCode,
  type ServerMsg,
} from '../shared/protocol';
import { applyAction, createShift, endShiftEarly, shiftClock, tickShift, type GameAction, type ShiftMode, type ShiftState, type Station } from '../shared/rules';
import { sanitizeStock, validShopName, emptyStock, type ShopName } from '../shared/shop';

export interface Conn {
  id: string;
  ip: string;
  send(msg: ServerMsg): void;
}

interface Player {
  seat: Seat;
  token: string;
  host: boolean;
  station: Station | null;
  conn: Conn | null;
  /** Recent action ids → the ack we sent, so retried actions are never applied twice. */
  acks: Map<string, ServerMsg>;
}

interface Room {
  code: string;
  players: [Player | null, Player | null];
  phase: RoomPhase;
  shift: ShiftState | null;
  decor: Equipped;
  paused: { seat: Seat; until: number } | null;
  shiftNumber: number;
  mode: ShiftMode;
  shopName: ShopName | null;
  /** When the current pause began, to freeze customer patience. */
  pausedAt: number | null;
  createdAt: number;
  lastActive: number;
}

export interface RoomOptions {
  now?: () => number;
  random?: () => number;
  randomToken?: () => string;
  /** How long a co-op shift waits for a disconnected partner. */
  pauseMs?: number;
  /** Close a room after this long with no accepted messages. */
  idleMs?: number;
  /** Drop a room this long after everyone disconnected. */
  emptyMs?: number;
  /** Hard cap on a room's lifetime. */
  maxAgeMs?: number;
  /** Invalid join/resume attempts allowed per IP per window. */
  joinFailLimit?: number;
  joinFailWindowMs?: number;
  log?: (msg: string) => void;
}

const MAX_ACKS = 64;

export class RoomManager {
  private rooms = new Map<string, Room>();
  private tokens = new Map<string, { code: string; seat: Seat }>();
  private byConn = new Map<string, { code: string; seat: Seat }>();
  private joinFails = new Map<string, { count: number; since: number }>();
  private now: () => number;
  private random: () => number;
  private randomToken: () => string;
  private opts: Required<Pick<RoomOptions, 'pauseMs' | 'idleMs' | 'emptyMs' | 'maxAgeMs' | 'joinFailLimit' | 'joinFailWindowMs'>>;
  private log: (msg: string) => void;

  constructor(options: RoomOptions = {}) {
    this.now = options.now ?? Date.now;
    this.random = options.random ?? Math.random;
    this.randomToken =
      options.randomToken ??
      (() => {
        const bytes = new Uint8Array(16);
        globalThis.crypto.getRandomValues(bytes);
        return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
      });
    this.opts = {
      pauseMs: options.pauseMs ?? 45_000,
      idleMs: options.idleMs ?? 20 * 60_000,
      emptyMs: options.emptyMs ?? 2 * 60_000,
      maxAgeMs: options.maxAgeMs ?? 3 * 60 * 60_000,
      joinFailLimit: options.joinFailLimit ?? 8,
      joinFailWindowMs: options.joinFailWindowMs ?? 60_000,
    };
    this.log = options.log ?? (() => {});
  }

  get roomCount(): number {
    return this.rooms.size;
  }

  // -------------------------------------------------------------------------

  handle(conn: Conn, msg: ClientMsg): void {
    if (!msg || typeof msg !== 'object' || typeof (msg as { t?: unknown }).t !== 'string') {
      return this.error(conn, 'bad-request', 'That message did not make sense.');
    }
    switch (msg.t) {
      case 'ping':
        return conn.send({ t: 'pong' });
      case 'create':
        return this.create(conn, msg);
      case 'join':
        return this.join(conn, msg);
      case 'resume':
        return this.resume(conn, msg);
      case 'station':
        return this.chooseStation(conn, msg.station);
      case 'swap':
        return this.swap(conn);
      case 'start':
        return this.start(conn, msg.decor, msg.shop);
      case 'mode':
        return this.setMode(conn, msg.mode);
      case 'again':
        return this.again(conn);
      case 'act':
        return this.act(conn, msg.id, msg.action);
      case 'leave':
        return this.leave(conn);
      default:
        return this.error(conn, 'bad-request', 'Unknown message.');
    }
  }

  disconnect(conn: Conn): void {
    const ref = this.byConn.get(conn.id);
    this.byConn.delete(conn.id);
    if (!ref) return;
    const room = this.rooms.get(ref.code);
    const player = room?.players[ref.seat];
    if (!room || !player || player.conn?.id !== conn.id) return;
    player.conn = null;
    if (room.phase === 'playing' && room.shift && !room.shift.ended && !room.paused) {
      room.paused = { seat: player.seat, until: this.now() + this.opts.pauseMs };
      room.pausedAt = this.now();
    }
    this.broadcastRoom(room);
  }

  tick(): void {
    const now = this.now();
    for (const room of [...this.rooms.values()]) {
      const connected = room.players.filter((p) => p?.conn).length;
      if (room.paused && now >= room.paused.until) {
        this.endEarlyAndClose(room, 'partner-timeout', 'Your partner did not come back in time, so the shift ended early.');
        continue;
      }
      if (connected === 0 && now - room.lastActive >= this.opts.emptyMs) {
        this.destroy(room);
        continue;
      }
      if (now - room.lastActive >= this.opts.idleMs || now - room.createdAt >= this.opts.maxAgeMs) {
        this.close(room, 'expired', 'This café room timed out after a long break.', null);
      }
    }
    for (const [ip, f] of this.joinFails) {
      if (now - f.since >= this.opts.joinFailWindowMs) this.joinFails.delete(ip);
    }
  }

  /** Run the shop-mode clock: impatient customers leave and new ones walk up. Call a few times a second. */
  tickShifts(): void {
    const now = this.now();
    for (const room of this.rooms.values()) {
      if (room.phase !== 'playing' || !room.shift || room.paused) continue;
      const r = tickShift(room.shift, now);
      if (!r) continue;
      room.shift = r.state;
      if (r.state.ended) room.phase = 'results';
      this.touch(room);
      this.broadcast(room, { t: 'events', events: r.events, by: 0 });
    }
  }

  shutdown(): void {
    for (const room of [...this.rooms.values()]) {
      this.close(room, 'server-shutdown', 'The café server is restarting. Please start a new room.', null);
    }
  }

  // -------------------------------------------------------------------------

  private create(conn: Conn, msg: Extract<ClientMsg, { t: 'create' }>): void {
    if (msg.v !== PROTOCOL_VERSION) return this.error(conn, 'version-mismatch', 'Please refresh the page to get the newest Capy Café.');
    this.detach(conn, true);
    const code = this.newCode();
    const now = this.now();
    const player: Player = { seat: 0, token: this.randomToken(), host: true, station: 'blender', conn, acks: new Map() };
    const room: Room = {
      code,
      players: [player, null],
      phase: 'lobby',
      shift: null,
      decor: sanitizeEquipped(msg.decor),
      paused: null,
      shiftNumber: 0,
      mode: 'relaxed',
      shopName: null,
      pausedAt: null,
      createdAt: now,
      lastActive: now,
    };
    this.rooms.set(code, room);
    this.tokens.set(player.token, { code, seat: 0 });
    this.byConn.set(conn.id, { code, seat: 0 });
    this.log(`room ${code} created`);
    conn.send({ t: 'welcome', code, token: player.token, seat: 0 });
    this.broadcastRoom(room);
  }

  private join(conn: Conn, msg: Extract<ClientMsg, { t: 'join' }>): void {
    if (msg.v !== PROTOCOL_VERSION) return this.error(conn, 'version-mismatch', 'Please refresh the page to get the newest Capy Café.');
    if (this.isBlocked(conn.ip)) return this.error(conn, 'rate-limited', 'Too many wrong codes. Take a breather and try again in a minute.');
    const code = normalizeCode(typeof msg.code === 'string' ? msg.code : '');
    const room = isValidCode(code) ? this.rooms.get(code) : undefined;
    if (!room) {
      this.noteFail(conn.ip);
      return this.error(conn, 'room-not-found', `We could not find café ${code || '????'}. Check the code with your partner.`);
    }
    if (room.phase === 'playing') return this.error(conn, 'room-full', 'That café is already in the middle of a shift.');
    if (room.players[1]) return this.error(conn, 'room-full', 'That café already has two players.');
    this.detach(conn, true);
    const host = room.players[0]!;
    const station: Station = host.station === 'counter' ? 'blender' : 'counter';
    const player: Player = { seat: 1, token: this.randomToken(), host: false, station, conn, acks: new Map() };
    room.players[1] = player;
    room.lastActive = this.now();
    this.tokens.set(player.token, { code: room.code, seat: 1 });
    this.byConn.set(conn.id, { code: room.code, seat: 1 });
    conn.send({ t: 'welcome', code: room.code, token: player.token, seat: 1 });
    this.broadcastRoom(room);
  }

  private resume(conn: Conn, msg: Extract<ClientMsg, { t: 'resume' }>): void {
    if (msg.v !== PROTOCOL_VERSION) return this.error(conn, 'version-mismatch', 'Please refresh the page to get the newest Capy Café.');
    if (this.isBlocked(conn.ip)) return this.error(conn, 'rate-limited', 'Too many tries. Please wait a minute.');
    const ref = typeof msg.token === 'string' ? this.tokens.get(msg.token) : undefined;
    const room = ref ? this.rooms.get(ref.code) : undefined;
    const player = ref && room ? room.players[ref.seat] : null;
    if (!ref || !room || !player || player.token !== msg.token) {
      if (!ref) this.noteFail(conn.ip);
      return this.error(conn, 'room-not-found', 'That café room has closed. It may have expired or the server restarted.');
    }
    if (player.conn && player.conn.id !== conn.id) {
      player.conn.send({ t: 'error', code: 'session-replaced', message: 'This café was opened in another window.' });
      this.byConn.delete(player.conn.id);
    }
    if (this.byConn.get(conn.id)?.code !== room.code) this.detach(conn, true);
    player.conn = conn;
    this.byConn.set(conn.id, { code: room.code, seat: player.seat });
    if (room.paused && room.players.every((p) => p?.conn)) room.paused = null;
    else if (room.paused?.seat === player.seat) {
      const other = room.players[player.seat === 0 ? 1 : 0];
      room.paused = other?.conn ? null : { seat: other!.seat, until: room.paused.until };
    }
    if (!room.paused && room.pausedAt !== null) {
      // Customers waited patiently while the shift was paused.
      if (room.shift) room.shift = shiftClock(room.shift, this.now() - room.pausedAt);
      room.pausedAt = null;
    }
    room.lastActive = this.now();
    conn.send({ t: 'welcome', code: room.code, token: player.token, seat: player.seat });
    this.broadcastRoom(room);
  }

  private chooseStation(conn: Conn, station: Station): void {
    const ctx = this.ctx(conn);
    if (!ctx) return;
    const { room, player } = ctx;
    if (room.phase === 'playing') return this.error(conn, 'wrong-phase', 'Swap stations between shifts.');
    if (station !== 'blender' && station !== 'counter') return this.error(conn, 'bad-request', 'Unknown station.');
    const other = room.players[player.seat === 0 ? 1 : 0];
    if (other?.station === station) return this.error(conn, 'station-taken', 'Your partner has that station. Tap Swap to trade.');
    player.station = station;
    this.touch(room);
  }

  private swap(conn: Conn): void {
    const ctx = this.ctx(conn);
    if (!ctx) return;
    const { room } = ctx;
    if (room.phase === 'playing') return this.error(conn, 'wrong-phase', 'Swap stations between shifts.');
    const [a, b] = room.players;
    if (!a || !b) {
      const solo = a ?? b;
      if (solo) solo.station = solo.station === 'blender' ? 'counter' : 'blender';
    } else {
      const s = a.station;
      a.station = b.station;
      b.station = s;
    }
    this.touch(room);
  }

  private setMode(conn: Conn, mode: ShiftMode): void {
    const ctx = this.ctx(conn);
    if (!ctx) return;
    if (!ctx.player.host) return this.error(conn, 'not-host', 'The host picks the shift type.');
    if (ctx.room.phase === 'playing') return this.error(conn, 'wrong-phase', 'Change the shift type between shifts.');
    if (mode !== 'relaxed' && mode !== 'shop') return this.error(conn, 'bad-request', 'Unknown shift type.');
    ctx.room.mode = mode;
    this.touch(ctx.room);
  }

  private start(conn: Conn, decor: Equipped, shop?: { name: unknown; day: unknown; stock: unknown }): void {
    const ctx = this.ctx(conn);
    if (!ctx) return;
    const { room, player } = ctx;
    if (!player.host) return this.error(conn, 'not-host', 'The host starts the shift.');
    if (room.phase === 'playing') return this.error(conn, 'wrong-phase', 'The shift already started.');
    const [a, b] = room.players;
    if (!a?.conn || !b?.conn || !a.station || !b.station || a.station === b.station) {
      return this.error(conn, 'need-two-players', 'You need a partner on the other station to start.');
    }
    room.decor = sanitizeEquipped(decor);
    const shopMode = room.mode === 'shop';
    const day = shopMode && typeof shop?.day === 'number' && Number.isFinite(shop.day) ? Math.max(1, Math.min(999, Math.floor(shop.day))) : 1;
    room.shopName = shopMode && validShopName(shop?.name) ? shop!.name as ShopName : null;
    room.shift = createShift({
      shiftId: `${room.code}-${room.shiftNumber + 1}-${this.randomToken().slice(0, 8)}`,
      seed: Math.floor(this.random() * 2 ** 31),
      guided: room.shiftNumber === 0,
      mode: room.mode,
      day,
      stock: shopMode ? sanitizeStock(shop?.stock, emptyStock()) : undefined,
      now: this.now(),
    });
    room.pausedAt = null;
    room.shiftNumber += 1;
    room.phase = 'playing';
    room.paused = null;
    for (const p of room.players) p?.acks.clear();
    this.touch(room);
  }

  private again(conn: Conn): void {
    const ctx = this.ctx(conn);
    if (!ctx) return;
    if (ctx.room.phase !== 'results') return;
    ctx.room.phase = 'lobby';
    this.touch(ctx.room);
  }

  private act(conn: Conn, id: unknown, action: GameAction): void {
    const ctx = this.ctx(conn);
    if (!ctx) return;
    const { room, player } = ctx;
    if (typeof id !== 'string' || id.length === 0 || id.length > 64) return this.error(conn, 'bad-request', 'Bad action id.');
    const cached = player.acks.get(id);
    if (cached) {
      conn.send(cached);
      conn.send({ t: 'room', room: this.view(room, player.seat) });
      return;
    }
    let ack: ServerMsg;
    if (room.phase !== 'playing' || !room.shift) {
      ack = { t: 'ack', id, ok: false, error: { code: 'shift-over', message: 'The shift is over.' } };
    } else if (room.paused) {
      ack = { t: 'ack', id, ok: false, error: { code: 'shift-over', message: 'Paused while your partner reconnects.' } };
    } else {
      const result = applyAction(room.shift, action, player.station ?? 'counter', this.now());
      if (result.ok) {
        room.shift = result.state;
        if (result.state.ended) room.phase = 'results';
        ack = { t: 'ack', id, ok: true };
        this.remember(player, id, ack);
        conn.send(ack);
        this.touch(room); // state first, then the events that animate it
        this.broadcast(room, { t: 'events', events: result.events, by: player.seat });
        return;
      }
      ack = { t: 'ack', id, ok: false, error: result.error };
    }
    this.remember(player, id, ack);
    conn.send(ack);
  }

  private leave(conn: Conn): void {
    const ctx = this.ctx(conn);
    if (!ctx) return;
    const { room, player } = ctx;
    this.byConn.delete(conn.id);
    if (room.phase === 'playing' && room.shift && !room.shift.ended) {
      this.tokens.delete(player.token);
      room.players[player.seat] = null;
      this.endEarlyAndClose(room, 'partner-left', 'Your partner left the café, so the shift ended early.');
      return;
    }
    if (player.host) {
      this.tokens.delete(player.token);
      room.players[0] = null;
      this.close(room, 'host-left', 'The host closed the café room.', null);
      return;
    }
    this.tokens.delete(player.token);
    room.players[player.seat] = null;
    room.phase = room.phase === 'results' ? 'lobby' : room.phase;
    this.touch(room);
  }

  // -------------------------------------------------------------------------

  private endEarlyAndClose(room: Room, reason: CloseReason, message: string): void {
    let payout = null;
    if (room.shift && !room.shift.ended) {
      const ended = endShiftEarly(room.shift);
      room.shift = ended.state;
      payout = ended.state.payout;
    }
    this.close(room, reason, message, payout);
  }

  private close(room: Room, reason: CloseReason, message: string, payout: ShiftState['payout']): void {
    for (const p of room.players) {
      if (!p) continue;
      p.conn?.send({ t: 'closed', reason, message, payout });
      if (p.conn) this.byConn.delete(p.conn.id);
    }
    this.destroy(room);
  }

  private destroy(room: Room): void {
    for (const p of room.players) if (p) this.tokens.delete(p.token);
    this.rooms.delete(room.code);
    this.log(`room ${room.code} closed`);
  }

  /** Leave whatever room this connection was in before joining another. */
  private detach(conn: Conn, explicit: boolean): void {
    if (explicit && this.byConn.has(conn.id)) this.leave(conn);
  }

  private ctx(conn: Conn): { room: Room; player: Player } | null {
    const ref = this.byConn.get(conn.id);
    const room = ref ? this.rooms.get(ref.code) : undefined;
    const player = ref && room ? room.players[ref.seat] : null;
    if (!room || !player || player.conn?.id !== conn.id) {
      this.error(conn, 'room-not-found', 'You are not in a café room.');
      return null;
    }
    return { room, player };
  }

  private remember(player: Player, id: string, ack: ServerMsg): void {
    player.acks.set(id, ack);
    if (player.acks.size > MAX_ACKS) player.acks.delete(player.acks.keys().next().value!);
  }

  private touch(room: Room): void {
    room.lastActive = this.now();
    this.broadcastRoom(room);
  }

  private newCode(): string {
    for (;;) {
      let code = '';
      for (let i = 0; i < CODE_LENGTH; i++) code += CODE_ALPHABET[Math.floor(this.random() * CODE_ALPHABET.length)];
      if (!this.rooms.has(code)) return code;
    }
  }

  private isBlocked(ip: string): boolean {
    const f = this.joinFails.get(ip);
    if (!f) return false;
    if (this.now() - f.since >= this.opts.joinFailWindowMs) {
      this.joinFails.delete(ip);
      return false;
    }
    return f.count >= this.opts.joinFailLimit;
  }

  private noteFail(ip: string): void {
    const now = this.now();
    const f = this.joinFails.get(ip);
    if (!f || now - f.since >= this.opts.joinFailWindowMs) this.joinFails.set(ip, { count: 1, since: now });
    else f.count += 1;
  }

  private error(conn: Conn, code: ServerErrorCode, message: string): void {
    conn.send({ t: 'error', code, message });
  }

  private view(room: Room, you: Seat): RoomView {
    return {
      code: room.code,
      phase: room.phase,
      you,
      players: room.players
        .filter((p): p is Player => !!p)
        .map((p) => ({ seat: p.seat, host: p.host, station: p.station, connected: !!p.conn })),
      decor: room.decor,
      shift: room.shift,
      paused: room.paused,
      shiftNumber: room.shiftNumber,
      mode: room.mode,
      shopName: room.shopName,
      now: this.now(),
    };
  }

  private broadcastRoom(room: Room): void {
    for (const p of room.players) p?.conn?.send({ t: 'room', room: this.view(room, p.seat) });
  }

  private broadcast(room: Room, msg: ServerMsg): void {
    for (const p of room.players) p?.conn?.send(msg);
  }
}
