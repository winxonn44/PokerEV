import { CHARTS, type Chart, type ChartId } from "../charts";
import { normalizeHand, type Hand } from "./hands";
import { seatsBefore, seatsFor, type Seat } from "./seats";

export type Action = "raise" | "call" | "fold";

export interface Spot {
  players: number;
  seat: Seat;
  /** The seat that opened with a raise, or undefined if it folded to you. */
  raisedBy?: Seat;
}

export type Decision =
  | { kind: "action"; action: Action; chart: Chart; reason: string }
  /** Everyone folded to the big blind: there's nothing to decide. */
  | { kind: "walk"; reason: string };

type RaiserGroup = "early" | "middle" | "late" | "sb";

function raiserGroup(seat: Seat): RaiserGroup {
  switch (seat) {
    case "UTG":
    case "UTG+1":
    case "UTG+2":
      return "early";
    case "LJ":
    case "HJ":
      return "middle";
    case "CO":
    case "BTN":
      return "late";
    case "SB":
      return "sb";
    case "BB":
      throw new Error("The big blind acts last preflop and can't open-raise");
  }
}

/** Which chart answers this spot, or null when the big blind gets a walk. Throws on impossible spots. */
export function chartFor(spot: Spot): Chart | null {
  const { players, seat, raisedBy } = spot;
  const seats = seatsFor(players);
  if (!seats.includes(seat)) throw new Error(`${seat} isn't at a ${players}-player table`);

  if (!raisedBy) {
    if (seat === "BB") return null;
    if (players === 2) return CHARTS["open/HU_BTN"];
    return CHARTS[`open/${seat}` as ChartId];
  }

  if (!seatsBefore(players, seat).includes(raisedBy)) {
    throw new Error(`${raisedBy} acts after ${seat}, so it can't have raised first`);
  }
  if (players === 2) return CHARTS["vs/hu_bb_btn"];

  const group = raiserGroup(raisedBy);
  const hero = seat === "BB" ? "bb" : seat === "SB" ? "sb" : "ip";
  return CHARTS[`vs/${hero}_${group}` as ChartId];
}

export function actionIn(chart: Chart, hand: Hand): Action {
  if (chart.raise.has(hand)) return "raise";
  if (chart.call.has(hand)) return "call";
  return "fold";
}

/** The preflop answer for a hand in a spot. */
export function decide(spot: Spot, handInput: string): Decision {
  const hand = normalizeHand(handInput);
  const chart = chartFor(spot);
  if (!chart) {
    return { kind: "walk", reason: "Everyone folded to you. You win the blinds." };
  }
  const action = actionIn(chart, hand);
  return { kind: "action", action, chart, reason: reasonFor(spot, action) };
}

function reasonFor({ players, seat, raisedBy }: Spot, action: Action): string {
  const where = players === 2 && seat === "BTN" ? "the button heads-up" : seat;
  if (!raisedBy) {
    if (action === "raise") return seat === "SB" ? "Raise to 3 BB from the SB" : `Open to 2.5 BB from ${where}`;
    return `Too weak to open from ${where}`;
  }
  const outOfPosition = seat === "SB" || seat === "BB";
  switch (action) {
    case "raise":
      return `3-bet the ${raisedBy} raise to about ${outOfPosition ? "4×" : "3×"}`;
    case "call":
      return `Call the ${raisedBy} raise`;
    case "fold":
      return `Too weak to play against a ${raisedBy} raise`;
  }
}
