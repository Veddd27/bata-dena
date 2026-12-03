"""Win probability: the features the models see, and wp_first(), the one number the rest of
the project uses ("chance the team batting first wins").

Training (03_train_wp.py) and every later use (04_simulate.py, 05_export.py) build features
through the functions below, so a model can never be fed a feature computed differently from
how it was trained (the classic "train/serve skew" bug).
"""

from pathlib import Path

import joblib
import numpy as np
import pandas as pd

MODELS_DIR = Path(__file__).parent / "models"
BALLS_PER_INNINGS = 120
MAX_REQUIRED_RATE = 36  # six sixes an over: anything above is "impossible" anyway

CHASE_FEATURES = ["runs_needed", "balls_left", "wickets_in_hand", "required_run_rate"]
FIRST_FEATURES = ["score", "legal_balls", "wickets", "current_run_rate"]


def chase_features(df):
    """Innings-2 state AFTER the ball -> chase model inputs. Needs score, wickets, legal_balls, target."""
    runs_needed = df["target"] - df["score"]
    balls_left = BALLS_PER_INNINGS - df["legal_balls"]
    # With 0 balls left the rate is undefined; any runs still needed make it "impossible".
    rate = np.where(balls_left > 0, runs_needed * 6 / balls_left.clip(lower=1), MAX_REQUIRED_RATE)
    return pd.DataFrame({
        "runs_needed": runs_needed,
        "balls_left": balls_left,
        "wickets_in_hand": 10 - df["wickets"],
        "required_run_rate": np.clip(rate, 0, MAX_REQUIRED_RATE),
    })


def first_features(df):
    """Innings-1 state AFTER the ball -> first-innings model inputs. Needs score, wickets, legal_balls."""
    return pd.DataFrame({
        "score": df["score"],
        "legal_balls": df["legal_balls"],
        "wickets": df["wickets"],
        "current_run_rate": df["score"] * 6 / df["legal_balls"].clip(lower=1),
    })


def chase_is_over(df):
    """True where the second innings has finished: target reached, all out, or balls used up."""
    return (df["score"] >= df["target"]) | (df["wickets"] >= 10) | (df["legal_balls"] >= BALLS_PER_INNINGS)


def load_models():
    return {
        "chase": joblib.load(MODELS_DIR / "chase.joblib"),
        "first": joblib.load(MODELS_DIR / "first_innings.joblib"),
    }


def wp_first_frame(df, models):
    """Vectorised wp_first for many states at once (the simulator calls this a lot).

    df needs: innings, score, wickets, legal_balls, target (target only matters in innings 2).
    """
    wp = np.full(len(df), np.nan)
    first = (df["innings"] == 1).to_numpy()
    second = ~first

    if first.any():
        wp[first] = models["first"].predict_proba(first_features(df[first]))[:, 1]

    if second.any():
        chase = df[second]
        over = chase_is_over(chase).to_numpy()
        chase_wp = np.empty(len(chase))
        # After the last ball the result is known, so no model is needed: 0 if the chase got
        # there, 1 if it fell short, 0.5 for the rare exact tie.
        reached = (chase["score"] >= chase["target"]).to_numpy()
        tied = (chase["score"] == chase["target"] - 1).to_numpy()
        chase_wp[over] = np.where(reached[over], 0.0, np.where(tied[over], 0.5, 1.0))
        if (~over).any():
            # The chase model answers "does the chasing side win?"; batting first wins otherwise.
            chase_wp[~over] = 1 - models["chase"].predict_proba(chase_features(chase[~over]))[:, 1]
        wp[second] = chase_wp

    return wp


def wp_first(state, models=None):
    """Probability that the team batting first wins, given the state AFTER a ball.

    state: {"innings": 1|2, "score": int, "wickets": int, "legal_balls": int, "target": int|None}
    """
    models = models or load_models()
    return float(wp_first_frame(pd.DataFrame([state]), models)[0])


__all__ = [
    "CHASE_FEATURES", "FIRST_FEATURES", "chase_features", "first_features", "chase_is_over",
    "load_models", "wp_first_frame", "wp_first",
]
