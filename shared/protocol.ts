// Messages between the browser and the room service.

import type { Equipped } from './decor';
import type { GameAction, GameEvent, Payout, RuleError, ShiftMode, ShiftState, Station } from './rules';
import type { ShopName, Stock } from './shop';

export const PROTOCOL_VERSION = 1;

export type Seat = 0 | 1;

export type ClientMsg =
  | { t: 'create'; v: number; decor: Equipped }
  | { t: 'join'; v: number; code: string }
  | { t: 'resume'; v: number; token: string }
  | { t: 'station'; station: Station }
  | { t: 'swap' }
  | { t: 'start'; decor: Equipped; shop?: HostShop }
  | { t: 'mode'; mode: ShiftMode }
  | { t: 'again' }
  | { t: 'act'; id: string; action: GameAction }
  | { t: 'leave' }
  | { t: 'ping' };

/** The host's shop, sent when a "Run the Shop" shift starts. */
export interface HostShop {
  name: ShopName | null;
  day: number;
  stock: Stock;
}

export interface PlayerView {
  seat: Seat;
  host: boolean;
  station: Station | null;
  connected: boolean;
}

export type RoomPhase = 'lobby' | 'playing' | 'results';

export interface RoomView {
  code: string;
  phase: RoomPhase;
  you: Seat;
  players: PlayerView[];
  /** Host's equipped décor, shown to both players during the shift. */
  decor: Equipped;
  shift: ShiftState | null;
  /** Set while the shift waits for a disconnected partner. */
  paused: { seat: Seat; until: number } | null;
  shiftNumber: number;
  /** Mode the host picked for the next shift. */
  mode: ShiftMode;
  /** The host's shop name (shop mode). */
  shopName: ShopName | null;
  /** Server clock (ms) when this view was sent. */
  now: number;
}

export type ServerErrorCode =
  | 'room-not-found'
  | 'room-full'
  | 'room-closed'
  | 'rate-limited'
  | 'bad-request'
  | 'version-mismatch'
  | 'station-taken'
  | 'need-two-players'
  | 'not-host'
  | 'wrong-phase'
  | 'session-replaced';

export type CloseReason = 'expired' | 'host-left' | 'partner-left' | 'partner-timeout' | 'server-shutdown';

export type ServerMsg =
  | { t: 'welcome'; code: string; token: string; seat: Seat }
  | { t: 'room'; room: RoomView }
  | { t: 'ack'; id: string; ok: true }
  | { t: 'ack'; id: string; ok: false; error: RuleError }
  | { t: 'events'; events: GameEvent[]; by: Seat }
  | { t: 'error'; code: ServerErrorCode; message: string }
  | { t: 'closed'; reason: CloseReason; message: string; payout: Payout | null }
  | { t: 'pong' };

/** Letters that are hard to confuse when read aloud or typed by a kid (no I, L, O). */
export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ';
export const CODE_LENGTH = 4;

export function normalizeCode(input: string): string {
  return input
    .toUpperCase()
    .replace(/[^A-Z]/g, '')
    .slice(0, CODE_LENGTH);
}

export function isValidCode(code: string): boolean {
  return code.length === CODE_LENGTH && [...code].every((c) => CODE_ALPHABET.includes(c));
}
