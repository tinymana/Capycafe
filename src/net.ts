// Browser side of the co-op room service: one WebSocket with automatic
// reconnect (using the private token), and actions that are safe to resend.

import type { Equipped } from '../shared/decor';
import {
  PROTOCOL_VERSION,
  type ClientMsg,
  type CloseReason,
  type RoomView,
  type Seat,
  type ServerErrorCode,
  type ServerMsg,
} from '../shared/protocol';
import type { GameAction, GameEvent, Payout, RuleError } from '../shared/rules';
import { uid } from './util';

export type NetStatus = 'connecting' | 'open' | 'reconnecting' | 'offline';
export type AckResult = { ok: true } | { ok: false; error: RuleError };

export interface StoredRoom {
  code: string;
  token: string;
  seat: Seat;
  url: string;
}

export type RoomEndReason = CloseReason | 'gone' | 'replaced' | 'lost';

export interface RoomClientEvents {
  room: (room: RoomView) => void;
  events: (events: GameEvent[], by: Seat) => void;
  status: (status: NetStatus) => void;
  error: (code: ServerErrorCode, message: string) => void;
  ended: (reason: RoomEndReason, message: string, payout: Payout | null) => void;
}

const STORE_KEY = 'capycafe.room';
const RETRY_DELAYS = [300, 800, 1500, 2500, 4000, 6000, 8000, 10000, 10000, 10000];

export class IntroError extends Error {
  constructor(
    public code: ServerErrorCode | 'unreachable',
    message: string,
  ) {
    super(message);
  }
}

/** sessionStorage, so two tabs in one browser can be two different players. */
export function storedRoom(): StoredRoom | null {
  try {
    const raw = sessionStorage.getItem(STORE_KEY);
    return raw ? (JSON.parse(raw) as StoredRoom) : null;
  } catch {
    return null;
  }
}

function storeRoom(value: StoredRoom | null) {
  try {
    if (value) sessionStorage.setItem(STORE_KEY, JSON.stringify(value));
    else sessionStorage.removeItem(STORE_KEY);
  } catch {
    /* ignore */
  }
}

export class RoomClient {
  room: RoomView | null = null;
  status: NetStatus = 'connecting';
  seat: Seat = 0;
  code = '';
  private token = '';
  private ws: WebSocket | null = null;
  private clockOffset = 0;
  private attempts = 0;
  private retryTimer: number | undefined;
  private disposed = false;
  private intro: { msg: ClientMsg; resolve: () => void; reject: (e: IntroError) => void } | null = null;
  private pending = new Map<string, { msg: ClientMsg; resolve: (r: AckResult) => void }>();
  private listeners: { [K in keyof RoomClientEvents]: Set<RoomClientEvents[K]> } = {
    room: new Set(),
    events: new Set(),
    status: new Set(),
    error: new Set(),
    ended: new Set(),
  };
  private onVisible = () => {
    if (document.visibilityState === 'visible' && this.token && this.ws?.readyState !== WebSocket.OPEN) this.reconnectNow();
  };

  constructor(public readonly url: string) {
    document.addEventListener('visibilitychange', this.onVisible);
    window.addEventListener('online', this.onVisible);
  }

  on<K extends keyof RoomClientEvents>(event: K, fn: RoomClientEvents[K]): () => void {
    this.listeners[event].add(fn);
    return () => this.listeners[event].delete(fn);
  }

  private emit<K extends keyof RoomClientEvents>(event: K, ...args: Parameters<RoomClientEvents[K]>) {
    for (const fn of this.listeners[event]) (fn as (...a: unknown[]) => void)(...args);
  }

  /** Server time estimate, for blending timers. */
  now(): number {
    return Date.now() + this.clockOffset;
  }

  create(decor: Equipped): Promise<void> {
    return this.begin({ t: 'create', v: PROTOCOL_VERSION, decor });
  }

  join(code: string): Promise<void> {
    return this.begin({ t: 'join', v: PROTOCOL_VERSION, code });
  }

  resume(stored: StoredRoom): Promise<void> {
    this.token = stored.token;
    this.code = stored.code;
    this.seat = stored.seat;
    return this.begin({ t: 'resume', v: PROTOCOL_VERSION, token: stored.token });
  }

  private begin(msg: ClientMsg): Promise<void> {
    return new Promise((resolve, reject) => {
      this.intro = { msg, resolve, reject };
      if (this.ws?.readyState === WebSocket.OPEN) this.raw(msg);
      else this.connect();
    });
  }

  send(msg: ClientMsg): void {
    this.raw(msg);
  }

  /** Send a game action. Resent with the same id after a reconnect, so it is applied at most once. */
  act(action: GameAction): Promise<AckResult> {
    const id = uid('a');
    const msg: ClientMsg = { t: 'act', id, action };
    return new Promise((resolve) => {
      this.pending.set(id, { msg, resolve });
      this.raw(msg);
    });
  }

  leave(): void {
    this.raw({ t: 'leave' });
    storeRoom(null);
    this.dispose();
  }

  dispose(): void {
    this.disposed = true;
    window.clearTimeout(this.retryTimer);
    document.removeEventListener('visibilitychange', this.onVisible);
    window.removeEventListener('online', this.onVisible);
    for (const p of this.pending.values()) p.resolve({ ok: false, error: { code: 'shift-over', message: 'Left the room.' } });
    this.pending.clear();
    const ws = this.ws;
    this.ws = null;
    if (ws && ws.readyState <= WebSocket.OPEN) {
      // Give a just-queued "leave" a moment to flush.
      setTimeout(() => ws.close(), 50);
    }
  }

  private raw(msg: ClientMsg) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }

  private setStatus(s: NetStatus) {
    if (this.status === s) return;
    this.status = s;
    this.emit('status', s);
  }

  private connect() {
    if (this.disposed) return;
    window.clearTimeout(this.retryTimer);
    this.setStatus(this.token ? 'reconnecting' : 'connecting');
    let ws: WebSocket;
    try {
      ws = new WebSocket(this.url);
    } catch {
      return this.handleDrop();
    }
    this.ws = ws;
    ws.onopen = () => {
      if (this.ws !== ws) return;
      this.attempts = 0;
      if (this.token) this.raw({ t: 'resume', v: PROTOCOL_VERSION, token: this.token });
      else if (this.intro) this.raw(this.intro.msg);
    };
    ws.onmessage = (e) => {
      if (this.ws !== ws) return;
      let msg: ServerMsg;
      try {
        msg = JSON.parse(String(e.data));
      } catch {
        return;
      }
      this.handle(msg);
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.handleDrop();
    };
  }

  private reconnectNow() {
    if (this.disposed) return;
    this.attempts = 0;
    this.ws?.close();
    this.ws = null;
    this.connect();
  }

  private handleDrop() {
    if (this.disposed) return;
    if (!this.token) {
      // Never got into a room: the service is unreachable.
      this.setStatus('offline');
      this.intro?.reject(new IntroError('unreachable', 'Could not reach the café server.'));
      this.intro = null;
      return;
    }
    if (this.attempts >= RETRY_DELAYS.length) {
      this.setStatus('offline');
      this.end('lost', 'Lost the connection to the café server.', null);
      return;
    }
    this.setStatus('reconnecting');
    this.retryTimer = window.setTimeout(() => this.connect(), RETRY_DELAYS[this.attempts++]);
  }

  private end(reason: RoomEndReason, message: string, payout: Payout | null) {
    storeRoom(null);
    this.emit('ended', reason, message, payout);
    this.dispose();
  }

  private handle(msg: ServerMsg) {
    switch (msg.t) {
      case 'welcome': {
        this.token = msg.token;
        this.code = msg.code;
        this.seat = msg.seat;
        storeRoom({ code: msg.code, token: msg.token, seat: msg.seat, url: this.url });
        this.setStatus('open');
        this.intro?.resolve();
        this.intro = null;
        // Resend anything that was in flight when the connection dropped.
        for (const p of this.pending.values()) this.raw(p.msg);
        return;
      }
      case 'room':
        this.clockOffset = msg.room.now - Date.now();
        this.room = msg.room;
        this.emit('room', msg.room);
        return;
      case 'events':
        this.emit('events', msg.events, msg.by);
        return;
      case 'ack': {
        const p = this.pending.get(msg.id);
        if (!p) return;
        this.pending.delete(msg.id);
        p.resolve(msg.ok ? { ok: true } : { ok: false, error: msg.error });
        return;
      }
      case 'closed':
        this.end(msg.reason, msg.message, msg.payout);
        return;
      case 'error': {
        if (this.intro) {
          const intro = this.intro;
          this.intro = null;
          if (intro.msg.t === 'resume') {
            this.end('gone', msg.message, null);
          } else {
            this.setStatus('offline');
            this.ws?.close();
            this.ws = null;
            this.disposed = true;
          }
          intro.reject(new IntroError(msg.code, msg.message));
          return;
        }
        if (msg.code === 'room-not-found' && this.token) {
          // Our resume token was not recognised (room expired or the server restarted).
          this.end('gone', msg.message, null);
          return;
        }
        if (msg.code === 'session-replaced') {
          this.end('replaced', msg.message, null);
          return;
        }
        this.emit('error', msg.code, msg.message);
        return;
      }
      case 'pong':
        return;
    }
  }
}
