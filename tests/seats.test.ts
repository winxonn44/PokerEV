import { seatsBefore, seatsFor } from "../src/poker/seats";

describe("seats", () => {
  it("uses the last N full-ring seats", () => {
    expect(seatsFor(9)).toEqual(["UTG", "UTG+1", "UTG+2", "LJ", "HJ", "CO", "BTN", "SB", "BB"]);
    expect(seatsFor(6)).toEqual(["LJ", "HJ", "CO", "BTN", "SB", "BB"]);
    expect(seatsFor(3)).toEqual(["BTN", "SB", "BB"]);
  });

  it("heads-up is button and big blind", () => {
    expect(seatsFor(2)).toEqual(["BTN", "BB"]);
  });

  it("has N seats with BB last for every table size", () => {
    for (let n = 2; n <= 9; n++) {
      expect(seatsFor(n)).toHaveLength(n);
      expect(seatsFor(n).at(-1)).toBe("BB");
    }
  });

  it("rejects table sizes outside 2–9", () => {
    expect(() => seatsFor(1)).toThrow();
    expect(() => seatsFor(10)).toThrow();
    expect(() => seatsFor(5.5)).toThrow();
  });

  it("lists the seats that act first", () => {
    expect(seatsBefore(6, "CO")).toEqual(["LJ", "HJ"]);
    expect(seatsBefore(6, "LJ")).toEqual([]);
    expect(() => seatsBefore(6, "UTG")).toThrow();
  });
});
