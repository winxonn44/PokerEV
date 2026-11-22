import { expandRange, expandToken } from "../src/poker/ranges";

describe("range shorthand", () => {
  it("expands pairs", () => {
    expect(expandToken("22+")).toHaveLength(13);
    expect(expandToken("TT+")).toEqual(["AA", "KK", "QQ", "JJ", "TT"]);
    expect(expandToken("99-66")).toEqual(["99", "88", "77", "66"]);
    expect(expandToken("77")).toEqual(["77"]);
  });

  it("expands kickers up to just below the top card", () => {
    expect(expandToken("A2s+")).toHaveLength(12);
    expect(expandToken("KTo+")).toEqual(["KQo", "KJo", "KTo"]);
    expect(expandToken("97s+")).toEqual(["98s", "97s"]);
    expect(expandToken("A5s-A2s")).toEqual(["A5s", "A4s", "A3s", "A2s"]);
    expect(expandToken("A2s-A5s")).toEqual(["A5s", "A4s", "A3s", "A2s"]);
  });

  it("rejects typos", () => {
    expect(() => expandToken("KAs")).toThrow(/higher card first/);
    expect(() => expandToken("A5s-K2s")).toThrow(/same top card/);
    expect(() => expandToken("A5s-A2o")).toThrow(/same top card/);
    expect(() => expandToken("AK")).toThrow();
    expect(() => expandRange(["A2s+", "A5s"])).toThrow(/twice/);
  });
});
