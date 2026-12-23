"""
Builds the S5 results: a bootstrap check of the simulator's confidence intervals, four figures, and
analysis/RESULTS.md with every table. Reads the newest summary per experiment in
sim/results/summary/ and the raw per-unit files in sim/results/raw/.

    python3 analysis/report.py          (or: npm run analysis)

Deterministic: the bootstrap uses a fixed seed.
"""

from __future__ import annotations

import glob
import json
import os
from pathlib import Path

import numpy as np
import pandas as pd
import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
SUMMARY = ROOT / "sim/results/summary"
FIGS = ROOT / "analysis/figures"
RESULTS_MD = ROOT / "analysis/RESULTS.md"
BOOT_RESAMPLES = 10_000
BOOT_SEED = 20261203
Z95 = 1.959963984540054

# Reference palette (dataviz skill): text inks, recessive grid, blue/red diverging pair.
INK, INK2, GRID, SURFACE = "#191919", "#666666", "#e6e6e6", "#ffffff"
BLUE, ORANGE, RED, NEUTRAL = "#257de0", "#f47230", "#ec4647", "#9c9c9c"

plt.rcParams.update({
    "figure.facecolor": SURFACE, "axes.facecolor": SURFACE, "savefig.facecolor": SURFACE,
    "axes.edgecolor": GRID, "axes.labelcolor": INK2, "xtick.color": INK2, "ytick.color": INK2,
    "text.color": INK, "axes.grid": True, "grid.color": GRID, "grid.linewidth": 0.8,
    "axes.spines.top": False, "axes.spines.right": False, "font.size": 10, "axes.titlesize": 12,
    "axes.titleweight": "bold", "axes.titlelocation": "left", "axes.axisbelow": True,
})


def latest(experiment: str, duplicate: bool | None = None) -> dict:
    """The newest saved summary for an experiment (optionally only duplicate or only rotating runs)."""
    files = sorted(glob.glob(str(SUMMARY / f"{experiment}-*.json")))
    runs = [json.load(open(f)) for f in files]
    if duplicate is not None:
        runs = [r for r in runs if r["config"]["duplicate"] == duplicate]
    if not runs:
        raise SystemExit(f"No summary for {experiment}: run `npm run sim -- {experiment}` first")
    return runs[-1]


def raw_path(summary: dict, table: int) -> Path:
    path = summary["tables"][table].get("rawFile")
    if not path or not (ROOT / path).exists():
        raise SystemExit(f"{summary['experiment']} table {table} has no raw file: rerun it with --raw")
    return ROOT / path


# ---------- bootstrap check ----------

def bootstrap_mean_ci(values: np.ndarray, resamples: int = BOOT_RESAMPLES, seed: int = BOOT_SEED) -> tuple[float, float]:
    """Percentile bootstrap CI of the mean. Resamples by drawing counts over the distinct values
    (a multinomial draw), which is exact and fast for long integer-valued data."""
    uniq, counts = np.unique(values, return_counts=True)
    rng = np.random.default_rng(seed)
    draws = rng.multinomial(len(values), counts / counts.sum(), size=resamples)
    means = draws @ uniq / len(values)
    lo, hi = np.percentile(means, [2.5, 97.5])
    return float(lo), float(hi)


def normal_ci(values: np.ndarray) -> tuple[float, float, float]:
    m = values.mean()
    se = values.std(ddof=1) / np.sqrt(len(values))
    return float(m), float(m - Z95 * se), float(m + Z95 * se)


def bootstrap_checks() -> pd.DataFrame:
    rows = []

    # E3: per duplicate set, PokerEV's average chips per hand minus Top-X%'s (= bb/100 per set).
    e3 = latest("e3-position")
    df = pd.read_csv(raw_path(e3, 0))
    agents = e3["tables"][0]["agents"]
    n = len(agents)
    a_cols = [c for c in df.columns if c.startswith("pokerev_")]
    b_cols = [c for c in df.columns if c.startswith("topx_")]
    d = df[a_cols].sum(axis=1) / (n * len(a_cols)) - df[b_cols].sum(axis=1) / (n * len(b_cols))
    rows.append(check_row("E3 PokerEV − Top-X% (per duplicate set)", d.to_numpy(float), e3["tables"][0]["compare"]["overall"]["bb100"]))

    # E0b heads-up: slot 0 per hand, no duplicate (single hands have the heaviest tails).
    e0b = latest("e0b-rotation-mirror")
    hu = pd.read_csv(raw_path(e0b, 0))
    rows.append(check_row("E0b heads-up mirror, slot 0 (per hand)", hu.iloc[:, 1].to_numpy(float), e0b["tables"][0]["slots"][0]["bb100"]))

    # E0b 6-max: slot 0 per hand.
    six = pd.read_csv(raw_path(e0b, 1))
    rows.append(check_row("E0b 6-max mirror, slot 0 (per hand)", six.iloc[:, 1].to_numpy(float), e0b["tables"][1]["slots"][0]["bb100"]))
    return pd.DataFrame(rows)


def check_row(label: str, values: np.ndarray, sim_bb100: float) -> dict:
    m, nlo, nhi = normal_ci(values)
    blo, bhi = bootstrap_mean_ci(values)
    half = (nhi - nlo) / 2
    worst = max(abs(nlo - blo), abs(nhi - bhi)) / half
    return {
        "check": label, "units": len(values), "mean": m, "sim_mean": sim_bb100,
        "normal_lo": nlo, "normal_hi": nhi, "boot_lo": blo, "boot_hi": bhi,
        "worst_gap_pct_of_halfwidth": 100 * worst, "agree": worst < 0.10,
    }


# ---------- figures ----------

BOT_LABEL = {"random": "Random", "station": "Calling station", "maniac": "Maniac", "rock": "Rock", "topx": "Top-X%"}


def e1_e2_table() -> pd.DataFrame:
    rows = []
    for exp, fmt in (("e1-hu", "Heads-up"), ("e2-6max", "6-max")):
        s = latest(exp)
        for t in s["tables"]:
            slot = t["slots"][0]
            opp = t["agents"][1]
            rows.append({
                "format": fmt, "opponent": BOT_LABEL[opp], "bb100": slot["bb100"], "ci_lo": slot["ci"][0], "ci_hi": slot["ci"][1],
                "hands_won_pct": slot["handsWon"], "glue_pct": t["glue"]["pokerev"]["gluePct"], "hands": t["hands"],
            })
    return pd.DataFrame(rows)


def fig_e1_e2(df: pd.DataFrame) -> None:
    fig, axes = plt.subplots(1, 2, figsize=(10, 3.4), sharex=True)
    for ax, fmt in zip(axes, ("Heads-up", "6-max")):
        sub = df[df["format"] == fmt].iloc[::-1]
        y = np.arange(len(sub))
        ax.errorbar(sub["bb100"], y, xerr=[sub["bb100"] - sub["ci_lo"], sub["ci_hi"] - sub["bb100"]], fmt="o", color=BLUE, markersize=7, capsize=3, linewidth=1.5)
        for yi, (_, r) in zip(y, sub.iterrows()):
            ax.annotate(f"+{r['bb100']:,.0f}   ({r['glue_pct']:.0f}% glue)", (r["bb100"], yi), xytext=(8, 0), textcoords="offset points", va="center", fontsize=9, color=INK)
        ax.set_yticks(y, sub["opponent"])
        ax.set_xscale("log")
        ax.set_xlim(8, 20_000)
        ax.set_title(fmt)
        ax.grid(axis="y", visible=False)
        ax.set_xlabel("PokerEV bb/100 (log scale), 95% CI")
    fig.suptitle("PokerEV wins against every basic bot", x=0.01, ha="left", fontsize=13, fontweight="bold")
    fig.text(0.01, -0.04, "10M hands per matchup, duplicate dealing. CIs are narrower than the dots. \"Glue\" = share of PokerEV's preflop decisions made by rules the app doesn't show.", fontsize=8.5, color=INK2)
    fig.tight_layout()
    fig.savefig(FIGS / "e1_e2_win_rates.png", dpi=160, bbox_inches="tight")
    plt.close(fig)


def e3_table() -> pd.DataFrame:
    t = latest("e3-position")["tables"][0]
    rows = [{"seat": s["seat"], "bb100": s["bb100"], "ci_lo": s["ci"][0], "ci_hi": s["ci"][1]} for s in t["compare"]["seats"]]
    o = t["compare"]["overall"]
    rows.append({"seat": "All seats", "bb100": o["bb100"], "ci_lo": o["ci"][0], "ci_hi": o["ci"][1]})
    return pd.DataFrame(rows)


def fig_e3(df: pd.DataFrame) -> None:
    fig, ax = plt.subplots(figsize=(7.5, 3.8))
    x = np.arange(len(df))
    colors = [NEUTRAL if s == "All seats" else (BLUE if v > 0 else RED) for s, v in zip(df["seat"], df["bb100"])]
    ax.bar(x, df["bb100"], width=0.62, color=colors, edgecolor=SURFACE, linewidth=2)
    ax.errorbar(x, df["bb100"], yerr=[df["bb100"] - df["ci_lo"], df["ci_hi"] - df["bb100"]], fmt="none", ecolor=INK, capsize=3, linewidth=1)
    ax.axhline(0, color=INK2, linewidth=1)
    for xi, v, lo, hi in zip(x, df["bb100"], df["ci_lo"], df["ci_hi"]):
        # Label past the end of the error bar, so it never sits on the whisker.
        ax.annotate(f"{v:+.1f}", (xi, hi if v > 0 else lo), xytext=(0, 5 if v > 0 else -5), textcoords="offset points", ha="center", va="bottom" if v > 0 else "top", fontsize=9, color=INK)
    ax.set_ylim(df["ci_lo"].min() - 2.5, df["ci_hi"].max() + 2.5)
    ax.set_xticks(x, df["seat"])
    ax.grid(axis="x", visible=False)
    ax.set_ylabel("PokerEV − Top-X%, bb/100")
    ax.set_title("Position-aware charts lose to one range for every seat")
    fig.text(0.01, -0.06, "Same cards (duplicate), 10M hands, 95% CIs. Blue: PokerEV better in that seat; red: worse. Top-X% calibrated to the same VPIP.", fontsize=8.5, color=INK2)
    fig.tight_layout()
    fig.savefig(FIGS / "e3_position_by_seat.png", dpi=160, bbox_inches="tight")
    plt.close(fig)


def fig_e3_convergence() -> None:
    e3 = latest("e3-position")
    df = pd.read_csv(raw_path(e3, 0))
    n = len(e3["tables"][0]["agents"])
    a_cols = [c for c in df.columns if c.startswith("pokerev_")]
    b_cols = [c for c in df.columns if c.startswith("topx_")]
    d = (df[a_cols].sum(axis=1) / (n * len(a_cols)) - df[b_cols].sum(axis=1) / (n * len(b_cols))).to_numpy(float)
    k = np.arange(1, len(d) + 1)
    run = np.cumsum(d) / k
    sd = d.std(ddof=1)
    hands = k * n
    start = 1000
    fig, ax = plt.subplots(figsize=(7.5, 3.4))
    ax.fill_between(hands[start:], (run - Z95 * sd / np.sqrt(k))[start:], (run + Z95 * sd / np.sqrt(k))[start:], color=BLUE, alpha=0.15, linewidth=0)
    ax.plot(hands[start:], run[start:], color=BLUE, linewidth=2)
    ax.axhline(0, color=INK2, linewidth=1)
    ax.set_xscale("log")
    ax.set_xlabel("hands played")
    ax.set_ylabel("PokerEV − Top-X%, bb/100")
    ax.set_title("E3 running estimate settles below zero")
    fig.text(0.01, -0.06, "Running mean over duplicate sets with its 95% band. Fixed hand count, set before running.", fontsize=8.5, color=INK2)
    fig.tight_layout()
    fig.savefig(FIGS / "e3_convergence.png", dpi=160, bbox_inches="tight")
    plt.close(fig)


def seat_table() -> pd.DataFrame:
    mirror = latest("e0b-rotation-mirror")["tables"][1]
    rock = latest("e2-6max")["tables"][3]
    return pd.DataFrame({
        "seat": [s["seat"] for s in mirror["seats"]],
        "mirror_bb100": [s["bb100"] for s in mirror["seats"]],
        "vs_rocks_bb100": [s["bb100"] for s in rock["slot0Seats"]],
    })


def fig_seats(df: pd.DataFrame) -> None:
    fig, ax = plt.subplots(figsize=(7.5, 3.6))
    x = np.arange(len(df))
    for col, color, label in (("mirror_bb100", BLUE, "PokerEV vs itself (E0b)"), ("vs_rocks_bb100", ORANGE, "PokerEV vs five Rocks (E2)")):
        ax.plot(x, df[col], color=color, linewidth=2, marker="o", markersize=8, markeredgecolor=SURFACE, markeredgewidth=2, label=label)
        ax.annotate(label, (x[-1], df[col].iloc[-1]), xytext=(8, 0), textcoords="offset points", va="center", fontsize=9, color=INK)
    ax.axhline(0, color=INK2, linewidth=1)
    ax.set_xticks(x, df["seat"])
    ax.set_xlim(-0.3, len(df) + 1.6)
    ax.grid(axis="x", visible=False)
    ax.set_ylabel("bb/100 in that seat")
    ax.set_title("Against itself, the button is worth no more than early seats")
    ax.legend(loc="lower left", frameon=False, fontsize=9)
    fig.text(0.01, -0.06, "Likely cause: the shared postflop rule ignores position. Against Rocks (who fold a lot) the usual order appears: button best, blinds worst.", fontsize=8.5, color=INK2)
    fig.tight_layout()
    fig.savefig(FIGS / "seat_values.png", dpi=160, bbox_inches="tight")
    plt.close(fig)


# ---------- write-up ----------

def md_table(df: pd.DataFrame, fmt: dict[str, str]) -> str:
    cols = list(fmt)
    lines = ["| " + " | ".join(cols) + " |", "|" + "---|" * len(cols)]
    for _, r in df.iterrows():
        lines.append("| " + " | ".join(fmt[c].format(r[c]) for c in cols) + " |")
    return "\n".join(lines)


def main() -> None:
    FIGS.mkdir(parents=True, exist_ok=True)
    boot = bootstrap_checks()
    e12 = e1_e2_table()
    e3 = e3_table()
    seats = seat_table()
    fig_e1_e2(e12)
    fig_e3(e3)
    fig_e3_convergence()
    fig_seats(seats)

    e12_md = e12.assign(ci=e12.apply(lambda r: f"[{r.ci_lo:+,.2f}, {r.ci_hi:+,.2f}]", axis=1))
    e3_md = e3.assign(ci=e3.apply(lambda r: f"[{r.ci_lo:+.2f}, {r.ci_hi:+.2f}]", axis=1))
    boot_md = boot.assign(normal=boot.apply(lambda r: f"[{r.normal_lo:+.2f}, {r.normal_hi:+.2f}]", axis=1),
                          bootstrap=boot.apply(lambda r: f"[{r.boot_lo:+.2f}, {r.boot_hi:+.2f}]", axis=1))
    text = f"""# Results (generated)

Generated by `analysis/report.py` from `sim/results/summary/` and `sim/results/raw/`. Don't edit by hand.

## E1 / E2: PokerEV against basic bots

{md_table(e12_md, {"format": "{}", "opponent": "{}", "bb100": "{:+,.2f}", "ci": "{}", "hands_won_pct": "{:.1f}%", "glue_pct": "{:.1f}%"})}

![E1/E2](figures/e1_e2_win_rates.png)

## E3: PokerEV minus Top-X%, same cards (bb/100)

{md_table(e3_md, {"seat": "{}", "bb100": "{:+.2f}", "ci": "{}"})}

![E3 by seat](figures/e3_position_by_seat.png)

![E3 convergence](figures/e3_convergence.png)

## Seat values

{md_table(seats, {"seat": "{}", "mirror_bb100": "{:+.2f}", "vs_rocks_bb100": "{:+.2f}"})}

![Seat values](figures/seat_values.png)

## Bootstrap check of the CI method

Normal-approximation 95% CI (what the simulator reports) vs a percentile bootstrap with
{BOOT_RESAMPLES:,} resamples (seed {BOOT_SEED}). They agree when both ends are within 10% of the
interval's half-width.

{md_table(boot_md, {"check": "{}", "units": "{:,}", "mean": "{:+.3f}", "normal": "{}", "bootstrap": "{}", "worst_gap_pct_of_halfwidth": "{:.1f}%", "agree": "{}"})}
"""
    RESULTS_MD.write_text(text)
    print(boot.to_string(index=False))
    print(f"\nWrote {RESULTS_MD.relative_to(ROOT)} and {len(os.listdir(FIGS))} figures in {FIGS.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
