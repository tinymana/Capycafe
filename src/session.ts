// A "play session" is what the shift screen talks to. Solo runs the rules
// locally; online forwards moves to the room service, which is authoritative.

import type { Equipped } from '../shared/decor';
import type { RoomView } from '../shared/protocol';
import { applyAction, shiftClock, tickShift, type ActionResult, type GameAction, type GameEvent, type ShiftState, type Station } from '../shared/rules';
import type { AckResult, RoomClient } from './net';

export interface SessionChange {
  events?: GameEvent[];
  byMe?: boolean;
}

export interface PlaySession {
  mode: 'solo' | 'online';
  shift(): ShiftState;
  myStations(): Station[];
  now(): number;
  decor(): Equipped;
  partner(): { station: Station | null; connected: boolean } | null;
  paused(): { until: number; who: 'partner' | 'me' | 'solo' } | null;
  /** Solo shop shifts can be paused (the customers wait). */
  canPause: boolean;
  pause(): void;
  resume(): void;
  /** Co-op: is this player the host (whose shop it is)? */
  isHost(): boolean;
  dispatch(action: GameAction): Promise<AckResult>;
  subscribe(fn: (change: SessionChange) => void): () => void;
  destroy(): void;
}

export class LocalSession implements PlaySession {
  mode = 'solo' as const;
  private listeners = new Set<(c: SessionChange) => void>();
  private pausedAt: number | null = null;
  private timer: number | undefined;
  constructor(
    private state: ShiftState,
    private equipped: Equipped,
  ) {
    if (state.mode === 'shop') this.timer = window.setInterval(() => this.tick(), 250);
  }
  get canPause() {
    return this.state.mode === 'shop';
  }
  isHost() {
    return true;
  }
  private tick() {
    if (this.pausedAt !== null || this.state.ended) return;
    const r = tickShift(this.state, this.now());
    if (!r) return;
    this.state = r.state;
    for (const fn of this.listeners) fn({ events: r.events, byMe: false });
  }
  pause() {
    if (!this.canPause || this.pausedAt !== null || this.state.ended) return;
    this.pausedAt = Date.now();
    for (const fn of this.listeners) fn({});
  }
  resume() {
    if (this.pausedAt === null) return;
    this.state = shiftClock(this.state, Date.now() - this.pausedAt);
    this.pausedAt = null;
    for (const fn of this.listeners) fn({});
  }
  shift() {
    return this.state;
  }
  myStations(): Station[] {
    return ['blender', 'counter'];
  }
  /** The clock stands still while a solo shift is paused. */
  now() {
    return this.pausedAt ?? Date.now();
  }
  decor() {
    return this.equipped;
  }
  partner() {
    return null;
  }
  paused() {
    return this.pausedAt !== null ? { until: 0, who: 'solo' as const } : null;
  }
  async dispatch(action: GameAction): Promise<AckResult> {
    const r: ActionResult = applyAction(this.state, action, 'both', this.now());
    if (!r.ok) return r;
    this.state = r.state;
    for (const fn of this.listeners) fn({ events: r.events, byMe: true });
    return { ok: true };
  }
  subscribe(fn: (c: SessionChange) => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  destroy() {
    window.clearInterval(this.timer);
    this.listeners.clear();
  }
}

export class OnlineSession implements PlaySession {
  mode = 'online' as const;
  private offs: Array<() => void> = [];
  private listeners = new Set<(c: SessionChange) => void>();
  constructor(private client: RoomClient) {
    this.offs.push(
      client.on('room', () => this.emit({})),
      client.on('events', (events, by) => this.emit({ events, byMe: by === client.seat })),
      client.on('status', () => this.emit({})),
    );
  }
  canPause = false;
  pause() {}
  resume() {}
  isHost() {
    return !!this.me()?.host;
  }
  private get room(): RoomView {
    return this.client.room!;
  }
  private emit(c: SessionChange) {
    for (const fn of this.listeners) fn(c);
  }
  shift() {
    return this.room.shift!;
  }
  me() {
    return this.room.players.find((p) => p.seat === this.room.you);
  }
  myStations(): Station[] {
    const s = this.me()?.station;
    return s ? [s] : [];
  }
  now() {
    return this.client.now();
  }
  decor() {
    return this.room.decor;
  }
  partner() {
    const p = this.room.players.find((x) => x.seat !== this.room.you);
    return p ? { station: p.station, connected: p.connected } : { station: null, connected: false };
  }
  paused() {
    if (this.client.status !== 'open') return { until: 0, who: 'me' as const };
    if (this.room.paused) return { until: this.room.paused.until, who: 'partner' as const };
    return null;
  }
  dispatch(action: GameAction) {
    return this.client.act(action);
  }
  subscribe(fn: (c: SessionChange) => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  destroy() {
    this.offs.forEach((f) => f());
    this.listeners.clear();
  }
}
