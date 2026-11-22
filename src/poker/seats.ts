/** Full-ring seats in preflop action order. BB always acts last preflop. */
export const FULL_RING = ["UTG", "UTG+1", "UTG+2", "LJ", "HJ", "CO", "BTN", "SB", "BB"] as const;
export type Seat = (typeof FULL_RING)[number];

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 9;

/**
 * Seats at a table of `players`, in preflop action order.
 * With N players the table is the last N full-ring seats, because what matters
 * is how many players act after you. Heads-up the button is also the small blind
 * and acts first preflop.
 */
export function seatsFor(players: number): Seat[] {
  if (!Number.isInteger(players) || players < MIN_PLAYERS || players > MAX_PLAYERS) {
    throw new Error(`Players must be ${MIN_PLAYERS}–${MAX_PLAYERS}, got ${players}`);
  }
  if (players === 2) return ["BTN", "BB"];
  return FULL_RING.slice(FULL_RING.length - players);
}

/** Seats that act before `seat` preflop (the ones that could have raised). */
export function seatsBefore(players: number, seat: Seat): Seat[] {
  const seats = seatsFor(players);
  const i = seats.indexOf(seat);
  if (i < 0) throw new Error(`${seat} isn't at a ${players}-player table`);
  return seats.slice(0, i);
}

/** Plain-English seat names for labels and tooltips. */
export const SEAT_NAMES: Record<Seat, string> = {
  UTG: "Under the gun",
  "UTG+1": "Under the gun +1",
  "UTG+2": "Under the gun +2",
  LJ: "Lojack",
  HJ: "Hijack",
  CO: "Cutoff",
  BTN: "Button",
  SB: "Small blind",
  BB: "Big blind",
};
