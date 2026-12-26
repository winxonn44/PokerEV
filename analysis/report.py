"""
Builds the results: a bootstrap check of the simulator's confidence intervals, seven figures, and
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


# ---------- E5: why did the charts lose? ----------

STYLES = ["shared", "stab", "position"]
STYLE_LABEL = {"shared": "Shared\n(ignores position)", "stab": "+ bluff when\nchecked to last", "position": "+ no weak c-bet\nunless last"}
E5 = [("e5a-postflop", "PokerEV − Top-X%", BLUE), ("e5b-widths", "Position-sized ranges", ORANGE), ("e5c-hands", "Choice of hands", NEUTRAL)]


def e5_set_diffs(summary: dict, table: int) -> np.ndarray:
    """Per duplicate set: bot A's average chips per hand minus bot B's (= bb/100 per set)."""
    t = summary["tables"][table]
    a, b = t["compare"]["a"], t["compare"]["b"]
    df = pd.read_csv(raw_path(summary, table))
    n = len(t["agents"])
    a_cols = [c for c in df.columns if c.startswith(f"{a}_")]
    b_cols = [c for c in df.columns if c.startswith(f"{b}_")]
    return (df[a_cols].sum(axis=1) / (n * len(a_cols)) - df[b_cols].sum(axis=1) / (n * len(b_cols))).to_numpy(float)


def e5_table() -> pd.DataFrame:
    rows = []
    for exp, label, _ in E5:
        s = latest(exp)
        base = e5_set_diffs(s, 0)
        for i, t in enumerate(s["tables"]):
            o = t["compare"]["overall"]
            d = base if i == 0 else e5_set_diffs(s, i)
            assert abs(d.mean() - o["bb100"]) < 1e-6, "raw file doesn't match the summary"
            m, lo, hi = normal_ci(d - base) if i else (0.0, 0.0, 0.0)
            rows.append({"comparison": label, "postflop": t["postflop"], "bb100": o["bb100"], "ci_lo": o["ci"][0], "ci_hi": o["ci"][1],
                         "change": f"{m:+.2f} [{lo:+.2f}, {hi:+.2f}]" if i else "–"})
    return pd.DataFrame(rows)


def e5_seat_table() -> pd.DataFrame:
    rows = []
    for i, t in enumerate(latest("e5a-postflop")["tables"]):
        mirror = latest("e5-seats")["tables"][i]
        for x, m in zip(t["compare"]["seats"], mirror["seats"]):
            rows.append({"postflop": t["postflop"], "seat": x["seat"], "mirror_bb100": m["bb100"], "bb100": x["bb100"], "ci_lo": x["ci"][0], "ci_hi": x["ci"][1]})
    return pd.DataFrame(rows)


def fig_e5(df: pd.DataFrame, seats: pd.DataFrame) -> None:
    fig, (left, right) = plt.subplots(1, 2, figsize=(11, 4))
    order = list(dict.fromkeys(seats["seat"]))
    for style, color in zip(STYLES, (NEUTRAL, ORANGE, BLUE)):
        sub = seats[seats["postflop"] == style]
        left.plot(np.arange(len(order)), sub["mirror_bb100"], color=color, linewidth=6 if style == "shared" else 2, marker="o", markersize=10 if style == "shared" else 6, label=style)
    left.axhline(0, color=INK2, linewidth=1)
    left.set_xticks(np.arange(len(order)), order)
    left.set_ylabel("bb/100 in that seat")
    left.set_title("Value of each seat, PokerEV vs itself")
    left.legend(frameon=False, fontsize=9, title="postflop rule", title_fontsize=9)
    x = np.arange(len(STYLES))
    for k, (_, label, color) in enumerate(E5):
        sub = df[df["comparison"] == label]
        right.errorbar(x + (k - 1) * 0.06, sub["bb100"], yerr=[sub["bb100"] - sub["ci_lo"], sub["ci_hi"] - sub["bb100"]], color=color, marker="o", markersize=6, linewidth=2, capsize=3, label=label)
    right.axhline(0, color=INK2, linewidth=1)
    right.set_xticks(x, [STYLE_LABEL[s] for s in STYLES])
    right.set_xlim(-0.3, 2.3)
    right.set_ylabel("bb/100, 95% CI")
    right.set_title("What the charts are worth")
    right.legend(frameon=False, fontsize=8.5, ncol=3, columnspacing=1, handlelength=1.4, loc="center", bbox_to_anchor=(0.5, 0.63))
    for ax in (left, right):
        ax.grid(axis="x", visible=False)
    fig.text(0.01, -0.05, "10M hands per point, same decks throughout. Position-sized ranges: Top-X% by seat − Top-X%. Choice of hands: PokerEV − Top-X% by seat.", fontsize=8.5, color=INK2)
    fig.tight_layout()
    fig.savefig(FIGS / "e5_postflop.png", dpi=160, bbox_inches="tight")
    plt.close(fig)


# ---------- E6: which part of the charts' choice of hands costs chips? ----------

E6_PARTS = ["Opens", "3-bets", "Calls"]


def e6_table() -> pd.DataFrame:
    t = latest("e6-hands")["tables"]
    rows = []
    for label, add, remove in [("All three", 0, None), *[(p, 1 + i, 4 + i) for i, p in enumerate(E6_PARTS)]]:
        row = {"part": label}
        for key, i in (("added", add), ("removed", remove)):
            o = t[i]["compare"]["overall"] if i is not None else None
            row[key] = o["bb100"] if o else np.nan
            row[f"{key}_half"] = (o["ci"][1] - o["ci"][0]) / 2 if o else np.nan
            row[f"{key}_md"] = f"{o['bb100']:+.2f} [{o['ci'][0]:+.2f}, {o['ci'][1]:+.2f}]" if o else "–"
        rows.append(row)
    return pd.DataFrame(rows)


def fig_e6(df: pd.DataFrame) -> None:
    sub = df[df["part"] != "All three"].iloc[::-1]
    y = np.arange(len(sub))
    fig, ax = plt.subplots(figsize=(7.5, 3))
    for key, color, dy, label in (("added", BLUE, 0.13, "added to the equity-order bot"), ("removed", ORANGE, -0.13, "removed from PokerEV")):
        ax.errorbar(sub[key], y + dy, xerr=sub[f"{key}_half"], fmt="o", color=color, markersize=7, capsize=3, linewidth=1.5, label=label)
    ax.axvline(0, color=INK2, linewidth=1)
    ax.set_yticks(y, sub["part"])
    ax.set_ylim(-0.5, 2.5)
    ax.set_xlim(-2.3, 1.4)
    ax.grid(axis="y", visible=False)
    ax.set_xlabel("what the charts' hands are worth in that part, bb/100, 95% CI")
    ax.set_title("Every part of the charts' hand choice costs a little")
    ax.legend(frameon=False, fontsize=9, loc="center right", title="Measured by the charts' hands being", title_fontsize=9)
    fig.text(0.01, -0.06, "Same range sizes throughout, 10M hands per point, same decks, shared postflop rule.", fontsize=8.5, color=INK2)
    fig.tight_layout()
    fig.savefig(FIGS / "e6_hand_choice.png", dpi=160, bbox_inches="tight")
    plt.close(fig)


# ---------- E7: do these bots fold pairs too easily? ----------

E7_LABEL = {"shared": "Folds them\n(shared rule)", "pocketpairs": "Calls one bet with\na pocket pair", "anypair": "Calls one bet with\nany pair"}


def e7_table() -> pd.DataFrame:
    by_hand = json.load(open(SUMMARY / "by-hand-e7-pairs.json"))["rows"]
    tables = latest("e7-pairs")["tables"]
    rows = []
    for i, r in enumerate(by_hand):
        g = {x["name"]: x for x in r["groups"]}
        pairs, total = g["pairs 22–TT"], g["all hands"]
        assert tables[i]["postflop"] == r["postflop"] and abs(tables[i]["compare"]["overall"]["bb100"] - total["bb100"]) < 1e-6, "by-hand file doesn't match the run"
        topx = tables[i + 3]["compare"]["overall"]
        pm = lambda x, h: f"{x:+.2f} ±{h:.2f}"
        rows.append({
            "postflop": r["postflop"], "pairs": pairs["bb100"], "pairs_half": pairs["half"], "rest": total["bb100"] - pairs["bb100"],
            "pairs_22_TT": pm(pairs["bb100"], pairs["half"]), "change": pm(pairs["change"]["bb100"], pairs["change"]["half"]) if i else "–",
            "all_hands": pm(total["bb100"], total["half"]), "vs_topx": pm(topx["bb100"], (topx["ci"][1] - topx["ci"][0]) / 2),
        })
    return pd.DataFrame(rows)


def fig_e7(df: pd.DataFrame) -> None:
    fig, ax = plt.subplots(figsize=(7.5, 3.6))
    x = np.arange(len(df))
    ax.bar(x, df["pairs"], width=0.55, color=[NEUTRAL, RED, RED])
    ax.errorbar(x, df["pairs"], yerr=df["pairs_half"], fmt="none", ecolor=INK, capsize=3, linewidth=1)
    half = df["pairs"].iloc[0] / 2
    ax.axhline(half, color=INK2, linewidth=1.2, linestyle="--")
    ax.annotate("bar had to stop above this line", (2.75, half), xytext=(0, 4), textcoords="offset points", ha="right", va="bottom", fontsize=8.5, color=INK, bbox={"facecolor": SURFACE, "edgecolor": "none", "pad": 1})
    ax.axhline(0, color=INK2, linewidth=1)
    for xi, v, h in zip(x, df["pairs"], df["pairs_half"]):
        ax.annotate(f"{v:+.1f}", (xi, v - h), xytext=(0, -5), textcoords="offset points", ha="center", va="top", fontsize=9, color=INK)
    ax.set_xticks(x, [E7_LABEL[s] for s in df["postflop"]])
    ax.set_xlim(-0.5, 2.8)
    ax.set_ylim(-9.5, 0.5)
    ax.grid(axis="x", visible=False)
    ax.set_ylabel("loss with pairs 22–TT, bb/100")
    ax.set_title("Folding pairs less makes the loss bigger, not smaller")
    fig.text(0.01, -0.05, "PokerEV − same range sizes with equity-order hands. Both bots use the rule. 10M hands per bar, same decks, 95% CIs.", fontsize=8.5, color=INK2)
    fig.tight_layout()
    fig.savefig(FIGS / "e7_pairs.png", dpi=160, bbox_inches="tight")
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
    e5 = e5_table()
    e5_seats = e5_seat_table()
    fig_e5(e5, e5_seats)
    e6 = e6_table()
    fig_e6(e6)
    e7 = e7_table()
    fig_e7(e7)

    with_ci = lambda df: df.assign(ci=df.apply(lambda r: f"[{r.ci_lo:+.2f}, {r.ci_hi:+.2f}]", axis=1))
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

## E5: the same comparison under three postflop rules (bb/100)

"Change" is against the shared rule, paired deck by deck.

{md_table(with_ci(e5), {"comparison": "{}", "postflop": "{}", "bb100": "{:+.2f}", "ci": "{}", "change": "{}"})}

![E5](figures/e5_postflop.png)

By seat: `mirror_bb100` is PokerEV against itself; `bb100` is PokerEV minus Top-X%.

{md_table(with_ci(e5_seats), {"postflop": "{}", "seat": "{}", "mirror_bb100": "{:+.2f}", "bb100": "{:+.2f}", "ci": "{}"})}

## E6: the charts' choice of hands, part by part (bb/100)

Added: the equity-order bot (Top-X% by seat) given that part of the charts, minus the same bot without it.
Removed: PokerEV minus a PokerEV with that part refilled from the equity order.

{md_table(e6, {"part": "{}", "added_md": "{}", "removed_md": "{}"})}

![E6](figures/e6_hand_choice.png)

## E7: calling a bet with pairs after the flop (bb/100)

First three columns: PokerEV minus Top-X% by seat, for hands 22–TT (with the paired change from the
shared rule) and for all hands. Last column: PokerEV minus Top-X%.

{md_table(e7, {"postflop": "{}", "pairs_22_TT": "{}", "change": "{}", "all_hands": "{}", "vs_topx": "{}"})}

![E7](figures/e7_pairs.png)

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
