import { useMemo, useState } from "react";
import { PlayerStepper } from "./components/PlayerStepper";
import { Table } from "./components/Table";
import { SituationToggle, type Situation } from "./components/SituationToggle";
import { HandGrid } from "./components/HandGrid";
import { AnswerTray, type TrayState } from "./components/AnswerTray";
import { chartFor, decide } from "./poker/decide";
import { seatsBefore, seatsFor, SEAT_NAMES, type Seat } from "./poker/seats";
import type { Hand } from "./poker/hands";

const PLAYERS_KEY = "pokerfold.players";

function loadPlayers(): number {
  try {
    const n = Number(localStorage.getItem(PLAYERS_KEY));
    if (n >= 2 && n <= 9) return n;
  } catch {
    /* storage blocked: use the default */
  }
  return 6;
}

export default function App() {
  const [players, setPlayersState] = useState(loadPlayers);
  const [seat, setSeat] = useState<Seat | null>(null);
  const [situation, setSituation] = useState<Situation>("folded");
  const [raisedBy, setRaisedBy] = useState<Seat | null>(null);
  const [hand, setHand] = useState<Hand | null>(null);

  const seats = seatsFor(players);
  const before = seat ? seatsBefore(players, seat) : [];

  function setPlayers(n: number) {
    setPlayersState(n);
    try {
      localStorage.setItem(PLAYERS_KEY, String(n));
    } catch {
      /* not saved; fine */
    }
    const stillSeated = seat !== null && seatsFor(n).includes(seat);
    if (!stillSeated) setSeat(null);
    if (raisedBy && !(stillSeated && seatsBefore(n, seat!).includes(raisedBy))) setRaisedBy(null);
  }

  function tapSeat(s: Seat) {
    if (situation === "raised" && seat && before.includes(s)) {
      setRaisedBy(s);
      return;
    }
    setSeat(s);
    if (raisedBy && !seatsBefore(players, s).includes(raisedBy)) setRaisedBy(null);
  }

  const spotReady = seat !== null && (situation === "folded" || raisedBy !== null);
  const spot = spotReady ? { players, seat: seat!, raisedBy: situation === "raised" ? raisedBy! : undefined } : null;
  const chart = useMemo(() => (spot ? chartFor(spot) : null), [spot?.players, spot?.seat, spot?.raisedBy]);

  let prompt: string;
  if (!seat) prompt = "Tap your seat";
  else if (situation === "raised" && before.length === 0) prompt = `Nobody acts before the ${seat}`;
  else if (situation === "raised" && !raisedBy) prompt = "Now tap the seat that raised";
  else prompt = situation === "raised" ? `${SEAT_NAMES[seat]}, facing a ${raisedBy} raise` : SEAT_NAMES[seat];

  let tray: TrayState;
  if (!seat) tray = { kind: "empty", message: "Tap your seat at the table" };
  else if (situation === "raised" && before.length === 0)
    tray = { kind: "empty", message: `You're first to act from the ${seat}. Switch to "Folded to me".` };
  else if (situation === "raised" && !raisedBy) tray = { kind: "empty", message: "Tap the seat that raised" };
  else if (!hand) tray = { kind: "empty", message: "Pick your hand on the grid" };
  else {
    const d = decide(spot!, hand);
    tray = d.kind === "walk" ? { kind: "walk", hand, reason: d.reason } : { kind: "action", hand, action: d.action, reason: d.reason };
  }

  return (
    <div className="app">
      <header className="rail-bar">
        <h1 className="wordmark">PokerFold</h1>
        <PlayerStepper value={players} onChange={setPlayers} />
      </header>

      <main className="layout">
        <section className="panel panel-table" aria-label="Table">
          <p className="eyebrow" aria-live="polite">
            {prompt}
          </p>
          <Table
            seats={seats}
            hero={seat}
            raisedBy={situation === "raised" ? raisedBy : null}
            raiseCandidates={situation === "raised" ? before : []}
            onTap={tapSeat}
          />
          <SituationToggle
            value={situation}
            onChange={(v) => {
              setSituation(v);
              if (v === "folded") setRaisedBy(null);
            }}
          />
        </section>

        <section className="panel panel-grid" aria-label="Your hand">
          <div className="grid-head">
            <p className="eyebrow">Your hand</p>
            {chart && (
              <p className="legend" aria-hidden="true">
                <span className="key key-raise" /> Raise
                {chart.call.size > 0 && (
                  <>
                    <span className="key key-call" /> Call
                  </>
                )}
                <span className="key key-fold" /> Fold
              </p>
            )}
          </div>
          <HandGrid selected={hand} onSelect={setHand} chart={chart} />
        </section>

        <AnswerTray state={tray} />
      </main>
    </div>
  );
}
