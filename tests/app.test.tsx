import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "../src/App";
import { decide } from "../src/poker/decide";

const tray = () => within(screen.getByRole("region", { name: "Answer" }));

describe("App click-through", () => {
  beforeEach(() => localStorage.clear());

  it("asks for a seat, then a hand, then answers like decide()", async () => {
    const user = userEvent.setup();
    render(<App />);
    expect(tray().getByText(/Tap your seat/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Lojack \(LJ\)/ }));
    expect(tray().getByText(/Pick your hand/)).toBeInTheDocument();

    for (const [label, hand] of [[/^ace king suited/, "AKs"], [/^seven two offsuit/, "72o"], [/^pair of threes/, "33"]] as const) {
      await user.click(screen.getByRole("gridcell", { name: label }));
      const d = decide({ players: 6, seat: "LJ" }, hand);
      if (d.kind !== "action") throw new Error("expected action");
      expect(tray().getByText(new RegExp(`^${d.action}$`, "i"))).toBeInTheDocument();
      expect(tray().getByText(d.reason)).toBeInTheDocument();
    }
  });

  it("handles facing a raise: pick seat, raiser, hand", async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole("button", { name: /Button \(BTN\)/ }));
    await user.click(screen.getByRole("radio", { name: "Someone raised" }));
    expect(tray().getByText(/Tap the seat that raised/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Cutoff \(CO\)/ }));
    await user.click(screen.getByRole("gridcell", { name: /^pair of sixes/ }));
    expect(tray().getByText(/^call$/i)).toBeInTheDocument();
    expect(tray().getByText("Call the CO raise")).toBeInTheDocument();
  });

  it("changing player count keeps or clears the seat", async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole("button", { name: /Lojack \(LJ\)/ }));
    await user.click(screen.getByRole("button", { name: "Fewer players" }));
    expect(screen.queryByRole("button", { name: /Lojack/ })).not.toBeInTheDocument();
    expect(tray().getByText(/Tap your seat/)).toBeInTheDocument();
  });

  it("tints the grid once a seat is picked", async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole("button", { name: /Cutoff \(CO\)/ }));
    expect(screen.getByRole("gridcell", { name: "pair of aces, raise" })).toBeInTheDocument();
    expect(screen.getByRole("gridcell", { name: "seven two offsuit, fold" })).toBeInTheDocument();
  });

  it("moves through the grid with arrow keys", async () => {
    const user = userEvent.setup();
    render(<App />);
    screen.getByRole("gridcell", { name: /^pair of aces/ }).focus();
    await user.keyboard("{ArrowRight}{ArrowDown}");
    expect(screen.getByRole("gridcell", { name: /^pair of kings/ })).toHaveFocus();
  });
});
