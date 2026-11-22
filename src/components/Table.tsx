import { SEAT_NAMES, type Seat } from "../poker/seats";

interface Props {
  seats: Seat[];
  hero: Seat | null;
  raisedBy: Seat | null;
  /** Seats that could have raised (they act before the hero). */
  raiseCandidates: Seat[];
  onTap: (seat: Seat) => void;
}

/** Seat positions around an ellipse, in percent. Action runs clockwise from just left of the bottom. */
function seatPos(i: number, n: number) {
  const theta = Math.PI / 2 + ((i + 0.5) * 2 * Math.PI) / n;
  return { x: 50 + 44 * Math.cos(theta), y: 50 + 40 * Math.sin(theta) };
}

/** A point between a seat and the table centre. */
function toward({ x, y }: { x: number; y: number }, f: number) {
  return { x: 50 + (x - 50) * f, y: 50 + (y - 50) * f };
}

/** Shifts a point sideways (along the table edge) so bet chips don't sit on the dealer button. */
function beside({ x, y }: { x: number; y: number }, d: number) {
  const len = Math.hypot(x - 50, y - 50) || 1;
  return { x: x - ((y - 50) / len) * d, y: y + ((x - 50) / len) * d };
}

export function Table({ seats, hero, raisedBy, raiseCandidates, onTap }: Props) {
  const n = seats.length;
  const positions = seats.map((_, i) => seatPos(i, n));
  const btnIndex = seats.indexOf("BTN");
  const dealer = toward(positions[btnIndex], 0.62);
  const raiserIndex = raisedBy ? seats.indexOf(raisedBy) : -1;
  const raiseChips = raiserIndex >= 0 ? beside(toward(positions[raiserIndex], 0.66), 9) : null;

  return (
    <div className="table">
      <div className="table-felt" aria-hidden="true" />
      {seats.map((s, i) => {
        const p = positions[i];
        const isHero = s === hero;
        const isRaiser = s === raisedBy;
        const canRaise = raiseCandidates.includes(s);
        const label = `${SEAT_NAMES[s]} (${s})${isHero ? ", your seat" : ""}${isRaiser ? ", raised" : ""}`;
        return (
          <button
            key={s}
            type="button"
            className={["seat", isHero && "is-hero", isRaiser && "is-raiser", canRaise && !isRaiser && "can-raise"]
              .filter(Boolean)
              .join(" ")}
            style={{ left: `${p.x}%`, top: `${p.y}%` }}
            aria-pressed={isHero || isRaiser}
            aria-label={label}
            title={SEAT_NAMES[s]}
            onClick={() => onTap(s)}
          >
            {s}
          </button>
        );
      })}
      <div className="dealer" style={{ left: `${dealer.x}%`, top: `${dealer.y}%` }} aria-hidden="true">
        D
      </div>
      {raiseChips && (
        <div className="bet-chips" style={{ left: `${raiseChips.x}%`, top: `${raiseChips.y}%` }} aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
      )}
    </div>
  );
}
