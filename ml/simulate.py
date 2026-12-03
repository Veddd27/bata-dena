"""Monte Carlo "what happens next" for any match state: the engine behind swing and chai risk.

    swing     = expected absolute change in wp_first over the next 6 legal balls
    chai_risk = chance of a wicket, or a wp_first move of 0.10+, within the next 12 legal balls

Both are about the FUTURE, which is the whole point of Bata Dena: a normal app alerts after the
wicket; these two numbers say "something is likely to happen soon" while there is still time
to come back to the screen.

Shared by 04_simulate.py (thresholds) and 05_export.py (demo matches).
"""

import json
from pathlib import Path

import numpy as np
import pandas as pd

from wp import BALLS_PER_INNINGS, chase_features, first_features

MODELS_DIR = Path(__file__).parent / "models"
OUTCOME_PROBS_PATH = MODELS_DIR / "outcome_probs.json"

N_SIMS = 2000
SWING_BALLS = 6
CHAI_BALLS = 12
CHAI_MOVE = 0.10
MAX_RUNS = 450  # grid size; sims that somehow pass this are clipped (never seen in real T20)

# One delivery's outcome. "extra" = a wide or no-ball: +1 run and the ball is bowled again.
OUTCOMES = ["dot", "1", "2", "3", "4", "6", "wicket", "extra"]
OUTCOME_RUNS = np.array([0, 1, 2, 3, 4, 6, 0, 1])
OUTCOME_LEGAL = np.array([True, True, True, True, True, True, True, False])
OUTCOME_WICKET = np.array([False, False, False, False, False, False, True, False])

PHASES = ["overs 1-6", "overs 7-15", "overs 16-20"]
BANDS = ["0-3 down", "4-6 down", "7-9 down"]


def phase_of(legal_balls_before):
    """0, 1 or 2 from how many legal balls were bowled BEFORE this delivery."""
    return np.digitize(legal_balls_before, [36, 90])


def band_of(wickets_before):
    return np.digitize(wickets_before, [4, 7])


def outcome_of(df):
    """Label each real delivery with one of OUTCOMES (used to estimate the probabilities)."""
    runs = df["runs_total"].to_numpy()
    by_runs = np.select([runs == 0, runs == 1, runs == 2, runs == 3, runs <= 5], [0, 1, 2, 3, 4], default=5)
    # 5s (overthrows) count as 4s and 7+ as 6s: rare, and close enough for "how likely is a big over".
    label = np.where(df["wickets_on_ball"].to_numpy() > 0, 6, by_runs)
    return np.where(df["legal"].to_numpy(), label, 7)


# ---------------------------------------------------------------- wp lookup grid

def build_wp_grid(models):
    """Precompute wp_first for EVERY possible state, so a simulation step is an array lookup.

    The simulator asks for wp_first hundreds of millions of times; the boosted model takes
    microseconds per row, a numpy index takes nanoseconds. States are whole numbers
    (runs, balls, wickets), so a grid over all of them is exact, not an approximation.

        first[score, legal_balls, wickets]          innings 1
        chase[runs_needed, balls_left, wickets]     innings 2, already flipped to wp_first
    """
    scores, balls, wickets = np.meshgrid(
        np.arange(MAX_RUNS + 1), np.arange(BALLS_PER_INNINGS + 1), np.arange(11), indexing="ij"
    )
    flat = pd.DataFrame({"score": scores.ravel(), "legal_balls": balls.ravel(), "wickets": wickets.ravel()})

    first = models["first"].predict_proba(first_features(flat))[:, 1].reshape(scores.shape)

    # Reuse the same index grid for the chase: axis 0 = runs needed, axis 1 = balls LEFT.
    needed, left = scores, balls
    chase = np.empty(needed.shape)
    over = (needed <= 0) | (left <= 0) | (wickets >= 10)
    # Finished chases are decided by the result, exactly as wp.wp_first_frame does it.
    chase[needed <= 0] = 0.0
    lost = over & (needed > 0)
    chase[lost] = np.where(needed[lost] == 1, 0.5, 1.0)  # one short = tie
    alive = ~over
    # chase_features works from score/target; any target works as long as target - score = needed.
    alive_states = pd.DataFrame({
        "score": np.zeros(alive.sum()),
        "target": needed[alive],
        "legal_balls": BALLS_PER_INNINGS - left[alive],
        "wickets": wickets[alive],
    })
    chase[alive] = 1 - models["chase"].predict_proba(chase_features(alive_states))[:, 1]

    return {"first": first, "chase": chase}


def lookup_wp(grid, innings, score, wickets, legal_balls, target):
    """wp_first for arrays of states, read from the grid."""
    wickets = np.clip(wickets, 0, 10)
    legal_balls = np.clip(legal_balls, 0, BALLS_PER_INNINGS)
    first = grid["first"][np.clip(score, 0, MAX_RUNS), legal_balls, wickets]
    needed = np.clip(np.nan_to_num(target, nan=0).astype(int) - score, 0, MAX_RUNS)
    chase = grid["chase"][needed, BALLS_PER_INNINGS - legal_balls, wickets]
    return np.where(innings == 1, first, chase)


# ---------------------------------------------------------------- simulation

def load_outcome_cumprobs():
    probs = json.loads(OUTCOME_PROBS_PATH.read_text(encoding="utf-8"))["probs"]
    table = np.array([[probs[phase][band] for band in BANDS] for phase in PHASES])  # (3, 3, 8)
    return np.cumsum(table, axis=-1)


def innings_over(innings, score, wickets, legal_balls, target):
    chase_won = (innings == 2) & (score >= np.nan_to_num(target, nan=np.inf))
    return (wickets >= 10) | (legal_balls >= BALLS_PER_INNINGS) | chase_won


def simulate_states(states, grid, cumprobs, rng, n_sims=N_SIMS):
    """swing and chai_risk for many states at once.

    states: DataFrame with innings, score, wickets, legal_balls, target (state AFTER a ball).
    Every state gets n_sims futures; all futures of all states advance together, one delivery
    per loop step, so numpy does the work instead of a Python loop per simulation.
    """
    n_states = len(states)
    rep = lambda column: np.repeat(states[column].to_numpy(), n_sims)
    innings = rep("innings")
    target = rep("target").astype(float)
    score = rep("score").astype(int)
    wickets = rep("wickets").astype(int)
    legal_balls = rep("legal_balls").astype(int)

    wp_start = lookup_wp(grid, innings, score, wickets, legal_balls, target)
    wp_now = wp_start.copy()
    wp_after_6 = np.full(len(score), np.nan)
    biggest_move = np.zeros(len(score))
    saw_wicket = np.zeros(len(score), dtype=bool)
    legal_done = np.zeros(len(score), dtype=int)
    alive = ~innings_over(innings, score, wickets, legal_balls, target)

    # 12 legal balls plus room for extras; in practice the loop ends after ~13-14 steps.
    for _ in range(CHAI_BALLS * 3):
        active = alive & (legal_done < CHAI_BALLS)
        if not active.any():
            break
        idx = np.flatnonzero(active)

        # Draw one outcome per active future from the table for its phase and wickets lost.
        cum = cumprobs[phase_of(legal_balls[idx]), band_of(wickets[idx])]
        draw = (rng.random(len(idx))[:, None] > cum).sum(axis=1).clip(max=len(OUTCOMES) - 1)

        score[idx] += OUTCOME_RUNS[draw]
        wickets[idx] += OUTCOME_WICKET[draw]
        legal_balls[idx] += OUTCOME_LEGAL[draw]
        legal_done[idx] += OUTCOME_LEGAL[draw]
        saw_wicket[idx] |= OUTCOME_WICKET[draw]

        wp_now[idx] = lookup_wp(grid, innings[idx], score[idx], wickets[idx], legal_balls[idx], target[idx])
        biggest_move[idx] = np.maximum(biggest_move[idx], np.abs(wp_now[idx] - wp_start[idx]))

        just_hit_6 = idx[(legal_done[idx] == SWING_BALLS) & np.isnan(wp_after_6[idx])]
        wp_after_6[just_hit_6] = wp_now[just_hit_6]

        alive[idx] = ~innings_over(innings[idx], score[idx], wickets[idx], legal_balls[idx], target[idx])

    # An innings that ended inside the first 6 balls: its final wp is "after 6 balls".
    unset = np.isnan(wp_after_6)
    wp_after_6[unset] = wp_now[unset]

    swing = np.abs(wp_after_6 - wp_start).reshape(n_states, n_sims).mean(axis=1)
    chai_risk = (saw_wicket | (biggest_move >= CHAI_MOVE)).reshape(n_states, n_sims).mean(axis=1)
    return swing, chai_risk


__all__ = [
    "OUTCOMES", "PHASES", "BANDS", "OUTCOME_PROBS_PATH", "N_SIMS", "phase_of", "band_of", "outcome_of",
    "build_wp_grid", "lookup_wp", "load_outcome_cumprobs", "simulate_states",
]
