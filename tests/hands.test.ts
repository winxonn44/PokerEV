import { ALL_HANDS, gridHand, handCell, normalizeHand } from "../src/poker/hands";

describe("hands", () => {
  it("has 169 hands: 13 pairs, 78 suited, 78 offsuit", () => {
    expect(ALL_HANDS).toHaveLength(169);
    expect(new Set(ALL_HANDS).size).toBe(169);
    expect(ALL_HANDS.filter((h) => h.length === 2)).toHaveLength(13);
    expect(ALL_HANDS.filter((h) => h.endsWith("s"))).toHaveLength(78);
    expect(ALL_HANDS.filter((h) => h.endsWith("o"))).toHaveLength(78);
  });

  it("puts pairs on the diagonal, suited above, offsuit below", () => {
    expect(gridHand(0, 0)).toBe("AA");
    expect(gridHand(0, 1)).toBe("AKs");
    expect(gridHand(1, 0)).toBe("AKo");
    expect(gridHand(12, 12)).toBe("22");
    expect(gridHand(11, 12)).toBe("32s");
    expect(gridHand(12, 11)).toBe("32o");
  });

  it("handCell is the inverse of gridHand", () => {
    for (let r = 0; r < 13; r++) for (let c = 0; c < 13; c++) expect(handCell(gridHand(r, c))).toEqual({ row: r, col: c });
  });

  it("normalizes loose input", () => {
    expect(normalizeHand("ka s")).toBe("AKs");
    expect(normalizeHand("KAo")).toBe("AKo");
    expect(normalizeHand("tt")).toBe("TT");
    expect(normalizeHand("10Jo")).toBe("JTo");
  });

  it("rejects bad hands", () => {
    expect(() => normalizeHand("AK")).toThrow(/suited/);
    expect(() => normalizeHand("AAs")).toThrow(/pair/);
    expect(() => normalizeHand("A1s")).toThrow();
    expect(() => normalizeHand("")).toThrow();
  });
});
