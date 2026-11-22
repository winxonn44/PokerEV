import { useRef, useState, type KeyboardEvent } from "react";
import { gridHand, handCell, RANKS, type Hand } from "../poker/hands";
import { actionIn } from "../poker/decide";
import type { Chart } from "../charts";

interface Props {
  selected: Hand | null;
  onSelect: (hand: Hand) => void;
  /** When set, every cell is tinted by what this chart does with it. */
  chart: Chart | null;
}

const RANK_NAMES: Record<string, string> = {
  A: "ace", K: "king", Q: "queen", J: "jack", T: "ten", "9": "nine", "8": "eight",
  "7": "seven", "6": "six", "5": "five", "4": "four", "3": "three", "2": "two",
};

function spoken(hand: Hand) {
  const a = RANK_NAMES[hand[0]];
  const b = RANK_NAMES[hand[1]];
  if (hand.length === 2) return `pair of ${a === "six" ? "sixe" : a}s`;
  return `${a} ${b} ${hand[2] === "s" ? "suited" : "offsuit"}`;
}

/** The 13×13 hand grid. Arrow keys move, Enter or Space picks. One tab stop for the whole grid. */
export function HandGrid({ selected, onSelect, chart }: Props) {
  const [focus, setFocus] = useState(() => (selected ? handCell(selected) : { row: 0, col: 0 }));
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  function move(e: KeyboardEvent) {
    const d: Record<string, [number, number]> = {
      ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1],
    };
    let next = focus;
    if (d[e.key]) next = { row: clamp(focus.row + d[e.key][0]), col: clamp(focus.col + d[e.key][1]) };
    else if (e.key === "Home") next = { row: focus.row, col: 0 };
    else if (e.key === "End") next = { row: focus.row, col: 12 };
    else return;
    e.preventDefault();
    setFocus(next);
    refs.current[next.row * 13 + next.col]?.focus();
  }

  return (
    <div className="hand-grid" role="grid" aria-label="Starting hands" onKeyDown={move}>
      {RANKS.map((_, row) => (
        <div role="row" key={row} className="hand-row">
          {RANKS.map((_, col) => {
            const hand = gridHand(row, col);
            const action = chart ? actionIn(chart, hand) : null;
            const isSel = hand === selected;
            const isFocus = focus.row === row && focus.col === col;
            const kind = row === col ? "pair" : row < col ? "suited" : "offsuit";
            return (
              <button
                key={col}
                ref={(el) => {
                  refs.current[row * 13 + col] = el;
                }}
                type="button"
                role="gridcell"
                tabIndex={isFocus ? 0 : -1}
                aria-selected={isSel}
                aria-label={`${spoken(hand)}${action ? `, ${action}` : ""}`}
                className={["cell", `cell-${kind}`, action && `cell-${action}`, isSel && "is-selected"]
                  .filter(Boolean)
                  .join(" ")}
                onClick={() => {
                  setFocus({ row, col });
                  onSelect(hand);
                }}
              >
                {hand}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}

const clamp = (n: number) => Math.max(0, Math.min(12, n));
