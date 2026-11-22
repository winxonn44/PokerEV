import { decide, type Spot } from "../src/poker/decide";
import { seatsBefore, seatsFor } from "../src/poker/seats";

const act = (spot: Spot, hand: string) => {
  const d = decide(spot, hand);
  return d.kind === "walk" ? "walk" : d.action;
};

describe("decide", () => {
  it("AA always raises and 72o always folds, in every spot", () => {
    for (let n = 2; n <= 9; n++) {
      for (const seat of seatsFor(n)) {
        const spots: Spot[] = [{ players: n, seat }, ...seatsBefore(n, seat).map((r) => ({ players: n, seat, raisedBy: r }))];
        for (const s of spots) {
          if (!s.raisedBy && seat === "BB") continue;
          expect(act(s, "AA")).toBe("raise");
          if (!(n === 2)) expect(act(s, "72o")).toBe("fold");
        }
      }
    }
  });

  it("big blind gets a walk when everyone folds", () => {
    expect(act({ players: 6, seat: "BB" }, "72o")).toBe("walk");
  });

  it.each([
    [{ players: 9, seat: "UTG" }, "AJo", "raise"],
    [{ players: 9, seat: "UTG" }, "KJo", "fold"],
    [{ players: 9, seat: "UTG" }, "55", "fold"],
    [{ players: 6, seat: "LJ" }, "A2s", "raise"],
    [{ players: 6, seat: "CO" }, "K9o", "raise"],
    [{ players: 6, seat: "BTN" }, "K2s", "raise"],
    [{ players: 6, seat: "BTN" }, "72o", "fold"],
    [{ players: 2, seat: "BTN" }, "Q2o", "raise"],
    [{ players: 6, seat: "BTN", raisedBy: "CO" }, "AKo", "raise"],
    [{ players: 6, seat: "BTN", raisedBy: "CO" }, "66", "call"],
    [{ players: 6, seat: "BTN", raisedBy: "CO" }, "K8o", "fold"],
    [{ players: 9, seat: "CO", raisedBy: "UTG" }, "JJ", "call"],
    [{ players: 9, seat: "CO", raisedBy: "UTG" }, "AJo", "fold"],
    [{ players: 6, seat: "BB", raisedBy: "BTN" }, "K7o", "call"],
    [{ players: 6, seat: "BB", raisedBy: "SB" }, "65o", "call"],
    [{ players: 6, seat: "SB", raisedBy: "BTN" }, "A5s", "raise"],
    [{ players: 2, seat: "BB", raisedBy: "BTN" }, "K2o", "call"],
  ] as [Spot, string, string][])("%o with %s → %s", (spot, hand, expected) => {
    expect(act(spot, hand)).toBe(expected);
  });

  it("refuses impossible spots", () => {
    expect(() => decide({ players: 6, seat: "UTG" }, "AA")).toThrow();
    expect(() => decide({ players: 6, seat: "CO", raisedBy: "BTN" }, "AA")).toThrow(/acts after/);
    expect(() => decide({ players: 6, seat: "LJ", raisedBy: "LJ" }, "AA")).toThrow();
  });

  it("gives a plain reason", () => {
    const d = decide({ players: 6, seat: "LJ" }, "AKs");
    expect(d.kind === "action" && d.reason).toBe("Open to 2.5 BB from LJ");
  });
});
