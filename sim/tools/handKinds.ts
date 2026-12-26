import type { Hand } from "../../src/poker/hands";

export const HAND_KINDS = ["pairs 22–66", "pairs 77–TT", "pairs JJ+", "suited aces", "offsuit aces", "other suited", "other offsuit"] as const;
export type HandKind = (typeof HAND_KINDS)[number];

/** Every hand is in exactly one kind. */
export function handKind(h: Hand): HandKind {
  if (h.length === 2) return "23456".includes(h[0]) ? "pairs 22–66" : "789T".includes(h[0]) ? "pairs 77–TT" : "pairs JJ+";
  if (h[0] === "A") return h[2] === "s" ? "suited aces" : "offsuit aces";
  return h[2] === "s" ? "other suited" : "other offsuit";
}
