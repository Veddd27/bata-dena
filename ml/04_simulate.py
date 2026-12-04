"""Estimate per-ball outcome probabilities, then set the drama thresholds.

1. From the TRAINING matches: how often a delivery is a dot, 1, 2, 3, 4, 6, wicket or extra,
   by phase (overs 1-6 / 7-15 / 16-20) and wickets lost (0-3 / 4-6 / 7-9).
2. For every ball of 100 random TEST matches: simulate swing and chai risk, and save their
   50th/70th/85th/95th percentiles. "Drama level high" later means "above p85 of an ordinary match".

Reads  ml/data/processed/deliveries.parquet, ml/models/*.joblib, ml/models/split.json
Writes ml/models/outcome_probs.json, public/data/thresholds.json

Usage (from the repo root):
    ml\\.venv\\Scripts\\python ml/04_simulate.py
"""

import json
import time
from pathlib import Path

import numpy as np
import pandas as pd

from simulate import (
    BANDS, N_SIMS, OUTCOME_PROBS_PATH, OUTCOMES, PHASES, band_of, build_wp_grid, load_outcome_cumprobs,
    lookup_wp, outcome_of, phase_of, simulate_states,
)
from wp import load_models, wp_first_frame

ML_DIR = Path(__file__).parent
REPO = ML_DIR.parent
DELIVERIES = ML_DIR / "data" / "processed" / "deliveries.parquet"
SPLIT = ML_DIR / "models" / "split.json"
THRESHOLDS = REPO / "public" / "data" / "thresholds.json"

SEED = 7
N_THRESHOLD_MATCHES = 100
PERCENTILES = [50, 70, 85, 95]
# Pseudo-counts borrowed from the phase's overall mix. A band like "7-9 down in the powerplay"
# has very few balls, so its raw frequencies are noisy; this pulls it gently toward its phase.
# Bands with thousands of balls barely move.
PRIOR_STRENGTH = 300

STATE_COLUMNS = ["match_id", "innings", "score", "wickets", "legal_balls", "target"]


def estimate_outcome_probs(df, train_matches):
    train = df[df["match_id"].isin(train_matches)]
    phase = phase_of(train["legal_balls"] - train["legal"].astype(int))
    band = band_of(train["wickets"] - train["wickets_on_ball"])
    outcome = outcome_of(train)

    counts = np.zeros((len(PHASES), len(BANDS), len(OUTCOMES)))
    np.add.at(counts, (phase, band, outcome), 1)

    probs = {}
    print(f"Outcome probabilities from {len(train_matches)} training matches ({len(train):,} deliveries)")
    print(f"  {'':<12}{'':<10}" + "".join(f"{o:>8}" for o in OUTCOMES) + "    balls")
    for p, phase_name in enumerate(PHASES):
        phase_mix = counts[p].sum(axis=0) / counts[p].sum()
        probs[phase_name] = {}
        for b, band_name in enumerate(BANDS):
            n = counts[p, b].sum()
            smoothed = (counts[p, b] + PRIOR_STRENGTH * phase_mix) / (n + PRIOR_STRENGTH)
            probs[phase_name][band_name] = [round(float(x), 5) for x in smoothed]
            print(f"  {phase_name:<12}{band_name:<10}" + "".join(f"{x:>8.3f}" for x in smoothed) + f"  {int(n):>7,}")

    OUTCOME_PROBS_PATH.write_text(json.dumps({
        "outcomes": OUTCOMES, "phases": PHASES, "bands": BANDS,
        "prior_strength": PRIOR_STRENGTH, "probs": probs,
    }, indent=1) + "\n", encoding="utf-8")


def check_grid(df, grid, models, test_matches):
    """The grid must give the same answer as calling the model directly."""
    sample = df[df["match_id"].isin(test_matches)].sample(5000, random_state=SEED)
    direct = wp_first_frame(sample, models)
    looked_up = lookup_wp(grid, sample["innings"].to_numpy(), sample["score"].to_numpy(),
                          sample["wickets"].to_numpy(), sample["legal_balls"].to_numpy(),
                          sample["target"].to_numpy(dtype=float))
    worst = np.abs(direct - looked_up).max()
    print(f"\nwp grid vs direct model on 5,000 test balls: largest difference {worst:.2e} "
          f"[{'PASS' if worst < 1e-9 else 'FAIL'}]")


def main():
    df = pd.read_parquet(DELIVERIES, columns=STATE_COLUMNS + ["legal", "runs_total", "wickets_on_ball", "train_eligible"])
    df["target"] = df["target"].astype(float)
    test_matches = set(json.loads(SPLIT.read_text(encoding="utf-8"))["test_matches"])
    eligible = set(df.loc[df["train_eligible"], "match_id"])
    train_matches = eligible - test_matches

    estimate_outcome_probs(df, train_matches)

    started = time.perf_counter()
    models = load_models()
    grid = build_wp_grid(models)
    print(f"\nBuilt wp grid: {grid['first'].size + grid['chase'].size:,} states in {time.perf_counter() - started:.1f}s")
    check_grid(df, grid, models, test_matches)

    rng = np.random.default_rng(SEED)
    chosen = rng.choice(sorted(test_matches), size=N_THRESHOLD_MATCHES, replace=False)
    cumprobs = load_outcome_cumprobs()

    started = time.perf_counter()
    swings, chais = [], []
    for match_id in chosen:
        states = df[df["match_id"] == match_id]
        swing, chai = simulate_states(states, grid, cumprobs, rng)
        swings.append(swing)
        chais.append(chai)
    swings, chais = np.concatenate(swings), np.concatenate(chais)
    print(f"Simulated {len(swings):,} balls x {N_SIMS:,} futures from {N_THRESHOLD_MATCHES} test matches "
          f"in {time.perf_counter() - started:.1f}s")

    thresholds = {
        "swing": {f"p{p}": round(float(np.percentile(swings, p)), 4) for p in PERCENTILES},
        "chaiRisk": {f"p{p}": round(float(np.percentile(chais, p)), 4) for p in PERCENTILES},
        "source": f"{len(swings)} balls from {N_THRESHOLD_MATCHES} random held-out matches, {N_SIMS} simulations each",
    }
    # Keep the ping-policy tuning from scripts/eval.js (done by hand on ind-pak-2022): it is not
    # derived from the simulation, so re-running this step must not wipe it.
    if THRESHOLDS.exists():
        previous = json.loads(THRESHOLDS.read_text(encoding="utf-8"))
        if "tuning" in previous:
            thresholds["tuning"] = previous["tuning"]
    THRESHOLDS.write_text(json.dumps(thresholds, indent=2) + "\n", encoding="utf-8")

    print("\nThresholds (saved to public/data/thresholds.json)")
    print(f"  {'':<10}" + "".join(f"{f'p{p}':>9}" for p in PERCENTILES))
    for key in ["swing", "chaiRisk"]:
        print(f"  {key:<10}" + "".join(f"{thresholds[key][f'p{p}']:>9.4f}" for p in PERCENTILES))


if __name__ == "__main__":
    main()
