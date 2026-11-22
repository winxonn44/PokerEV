import type { Action } from "../poker/decide";
import type { Hand } from "../poker/hands";

export type TrayState =
  | { kind: "empty"; message: string }
  | { kind: "walk"; hand: Hand; reason: string }
  | { kind: "action"; hand: Hand; action: Action; reason: string };

/** Example suits so the two cards read as the hand: suited shares a suit, offsuit and pairs don't. */
function cardsFor(hand: Hand): { rank: string; suit: string; red: boolean }[] {
  const suited = hand.endsWith("s");
  return [
    { rank: hand[0], suit: "♠", red: false },
    suited ? { rank: hand[1], suit: "♠", red: false } : { rank: hand[1], suit: "♥", red: true },
  ];
}

const WORD: Record<Action, string> = { raise: "Raise", call: "Call", fold: "Fold" };

export function AnswerTray({ state }: { state: TrayState }) {
  const hand = state.kind === "empty" ? null : state.hand;
  const action = state.kind === "action" ? state.action : null;
  const faceDown = action === "fold" || hand === null;

  return (
    <section className={`tray tray-${action ?? state.kind}`} aria-label="Answer">
      <div className="tray-cards" aria-hidden="true">
        {(hand ? cardsFor(hand) : [null, null]).map((c, i) => (
          <div key={i} className={`card${faceDown ? " is-down" : ""}`}>
            <div className="card-face card-front">
              {c && (
                <>
                  <span className="card-rank">{c.rank === "T" ? "10" : c.rank}</span>
                  <span className={`card-suit${c.red ? " is-red" : ""}`}>{c.suit}</span>
                </>
              )}
            </div>
            <div className="card-face card-back" />
          </div>
        ))}
      </div>

      <div className="tray-text" aria-live="polite" aria-atomic="true">
        {state.kind === "empty" && <p className="tray-empty">{state.message}</p>}
        {state.kind === "walk" && (
          <>
            <p className="tray-action">You win</p>
            <p className="tray-reason">{state.reason}</p>
          </>
        )}
        {state.kind === "action" && (
          <>
            <p className="tray-action" data-action={state.action}>
              {WORD[state.action]}
            </p>
            <p className="tray-reason">
              <span className="sr-only">{state.hand}: </span>
              {state.reason}
            </p>
          </>
        )}
      </div>

      {(action === "raise" || action === "call") && (
        <div key={`${action}-${hand}`} className={`chip chip-${action}`} aria-hidden="true" />
      )}
    </section>
  );
}
