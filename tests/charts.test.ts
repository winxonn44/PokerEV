import { CHARTS } from "../src/charts";
import { ALL_HANDS } from "../src/poker/hands";
import { chartFor } from "../src/poker/decide";
import { seatsBefore, seatsFor } from "../src/poker/seats";

const pct = (n: number) => Math.round((n / 1326) * 1000) / 10;
const combos = (h: string) => (h.length === 2 ? 6 : h.endsWith("s") ? 4 : 12);

describe("charts", () => {
  it("only list real hands", () => {
    const all = new Set(ALL_HANDS);
    for (const c of Object.values(CHARTS)) for (const h of [...c.raise, ...c.call]) expect(all.has(h)).toBe(true);
  });

  it("open ranges are nested: anything UTG opens, every later seat opens too", () => {
    const order = ["UTG", "UTG+1", "UTG+2", "LJ", "HJ", "CO", "BTN"] as const;
    for (let i = 1; i < order.length; i++) {
      const tighter = CHARTS[`open/${order[i - 1]}`].raise;
      const looser = CHARTS[`open/${order[i]}`].raise;
      for (const h of tighter) expect(looser.has(h), `${h} opens from ${order[i - 1]} but not ${order[i]}`).toBe(true);
    }
  });

  it("open ranges widen to sensible sizes", () => {
    const size = (id: keyof typeof CHARTS) => pct([...CHARTS[id].raise].reduce((s, h) => s + combos(h), 0));
    expect(size("open/UTG")).toBeGreaterThan(8);
    expect(size("open/UTG")).toBeLessThan(15);
    expect(size("open/BTN")).toBeGreaterThan(38);
    expect(size("open/BTN")).toBeLessThan(55);
    expect(size("open/HU_BTN")).toBeGreaterThan(70);
  });

  it("there is a chart for every possible spot at every table size", () => {
    for (let n = 2; n <= 9; n++) {
      for (const seat of seatsFor(n)) {
        expect(() => chartFor({ players: n, seat })).not.toThrow();
        for (const raisedBy of seatsBefore(n, seat)) {
          expect(chartFor({ players: n, seat, raisedBy }), `${n}p ${seat} vs ${raisedBy}`).toBeTruthy();
        }
      }
    }
  });
});
