"""Train the two win-probability models and check that they are honest.

(a) chase model, innings 2:  P(chasing team wins | runs needed, balls left, wickets in hand, required rate)
(b) first-innings model:     P(team batting first wins | score, balls bowled, wickets, run rate)

For each: a logistic regression baseline vs a monotonic gradient-boosted model, compared on
matches the models never saw. The better-calibrated one (lower Brier score) is saved.

Reads  ml/data/processed/deliveries.parquet
Writes ml/models/chase.joblib, ml/models/first_innings.joblib, ml/models/split.json,
       ml/reports/calibration.png, ml/reports/wp_metrics.json

Usage (from the repo root):
    ml\\.venv\\Scripts\\python ml/03_train_wp.py
"""

import json
from pathlib import Path

import joblib
import matplotlib

matplotlib.use("Agg")  # write the PNG without needing a window
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
from sklearn.calibration import calibration_curve
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import brier_score_loss, log_loss
from sklearn.model_selection import GroupShuffleSplit
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

from wp import (
    CHASE_FEATURES, FIRST_FEATURES, MODELS_DIR, chase_features, chase_is_over, first_features,
    load_models, wp_first, wp_first_frame,
)

ML_DIR = Path(__file__).parent
DELIVERIES = ML_DIR / "data" / "processed" / "deliveries.parquet"
REPORTS_DIR = ML_DIR / "reports"
SEED = 42

# +1: chance must rise with this feature, -1: must fall, 0: free.
# These encode cricket common sense the data is too noisy to guarantee on its own: one more
# wicket in hand can never make a chase LESS likely to succeed.
CHASE_MONOTONIC = {"runs_needed": -1, "balls_left": 1, "wickets_in_hand": 1, "required_run_rate": -1}
FIRST_MONOTONIC = {"score": 1, "legal_balls": 0, "wickets": -1, "current_run_rate": 0}


def load_training_rows():
    columns = ["match_id", "innings", "legal", "batting_team", "winner", "score", "wickets",
               "legal_balls", "target", "train_eligible"]
    df = pd.read_parquet(DELIVERIES, columns=columns)

    # train_eligible (from 02_build_states.py) already drops no result, D/L or reduced overs,
    # ties, umpire 7-ball overs and the 3 demo matches, so every match left is a full 20-over game.
    df = df[df["train_eligible"] & df["legal"]].copy()

    # Categoricals with different category lists can't be compared directly, so compare as text.
    df["batting_side_won"] = (df["winner"].astype(str) == df["batting_team"].astype(str)).astype(int)
    df["target"] = df["target"].astype(float)
    return df


def split_by_match(df):
    """80/20 split of MATCHES, shared by both models. Every ball of a match lands on one side."""
    matches = df["match_id"].drop_duplicates().to_numpy()
    splitter = GroupShuffleSplit(n_splits=1, test_size=0.2, random_state=SEED)
    train_idx, test_idx = next(splitter.split(matches, groups=matches))
    return set(matches[train_idx]), set(matches[test_idx])


def candidates(monotonic):
    return {
        # Baseline: a straight line through the (scaled) features, squashed into 0..1.
        "logistic": make_pipeline(StandardScaler(), LogisticRegression(max_iter=1000)),
        # Boosted trees can bend (e.g. 2 wickets in hand matters far more late than early),
        # while the constraints stop them learning nonsense from noisy patches of data.
        # min_samples_leaf is large on purpose: the ~115 balls of one match are near-copies of
        # each other, so a small leaf could memorise a single match instead of a pattern.
        # No early stopping: its validation split is by ball, which would leak matches.
        "boosted": HistGradientBoostingClassifier(
            max_iter=300,
            learning_rate=0.05,
            max_leaf_nodes=31,
            min_samples_leaf=200,
            l2_regularization=1.0,
            monotonic_cst=list(monotonic.values()),
            early_stopping=False,
            random_state=SEED,
        ),
    }


def train_pair(name, X_train, y_train, X_test, y_test, monotonic):
    print(f"\n[{name}]  train rows {len(X_train):,}  test rows {len(X_test):,}  "
          f"(base rate {y_train.mean():.3f})")
    results = {}
    for kind, model in candidates(monotonic).items():
        model.fit(X_train, y_train)
        p = model.predict_proba(X_test)[:, 1]
        results[kind] = {
            "model": model,
            "proba": p,
            "log_loss": log_loss(y_test, p),
            "brier": brier_score_loss(y_test, p),
        }
        print(f"  {kind:<9} log loss {results[kind]['log_loss']:.4f}   Brier {results[kind]['brier']:.4f}")

    best = min(results, key=lambda kind: results[kind]["brier"])
    print(f"  kept: {best} (lower Brier score = better calibrated)")
    return results, best


def plot_calibration(panels):
    """One panel per model: predicted chance (x) against how often it actually happened (y)."""
    fig, axes = plt.subplots(1, len(panels), figsize=(11, 5))
    for ax, (title, y_test, results) in zip(axes, panels):
        ax.plot([0, 1], [0, 1], linestyle="--", color="grey", linewidth=1, label="perfectly calibrated")
        for kind, style in [("logistic", "o-"), ("boosted", "s-")]:
            observed, predicted = calibration_curve(y_test, results[kind]["proba"], n_bins=10, strategy="quantile")
            ax.plot(predicted, observed, style, markersize=4, label=f"{kind} (Brier {results[kind]['brier']:.3f})")
        ax.set_title(title)
        ax.set_xlabel("predicted win chance")
        ax.set_ylabel("actual win rate in test matches")
        ax.set_xlim(0, 1)
        ax.set_ylim(0, 1)
        ax.set_aspect("equal")
        ax.legend(loc="upper left", fontsize=8)
    fig.suptitle("Reliability on held-out matches (10 bins, equal number of balls each)")
    fig.tight_layout()
    REPORTS_DIR.mkdir(parents=True, exist_ok=True)
    fig.savefig(REPORTS_DIR / "calibration.png", dpi=130)
    plt.close(fig)


def print_sanity_states(models):
    print("\nSanity states (wp_first = chance the team batting first wins)")
    states = [
        ("chasing 160, 31/4 after 7 overs", {"innings": 2, "score": 31, "wickets": 4, "legal_balls": 42, "target": 160}),
        ("need 30 off 30, 6 wickets in hand", {"innings": 2, "score": 130, "wickets": 4, "legal_balls": 90, "target": 160}),
        ("need 16 off 6, 3 wickets in hand", {"innings": 2, "score": 144, "wickets": 7, "legal_balls": 114, "target": 160}),
        ("first innings 60/0 after 6 overs", {"innings": 1, "score": 60, "wickets": 0, "legal_balls": 36, "target": None}),
    ]
    for label, state in states:
        print(f"  {label:<36} wp_first = {wp_first(state, models):.3f}")


def print_innings_break_jumps(df, test_matches, models):
    """The two models meet at the innings break. If they disagree there, the curve would jump for
    no cricket reason, so: last ball of innings 1 vs first ball of innings 2."""
    print("\nInnings-break jump on 5 test matches (should be small)")
    rng = np.random.default_rng(SEED)
    for match_id in rng.choice(sorted(test_matches), size=5, replace=False):
        match = df[df["match_id"] == match_id]
        end_first = match[match["innings"] == 1].tail(1)
        start_second = match[match["innings"] == 2].head(1)
        before = wp_first_frame(end_first, models)[0]
        after = wp_first_frame(start_second, models)[0]
        first = end_first.iloc[0]
        print(f"  {match_id:<8} {first['score']:>3}/{first['wickets']:<2} -> {before:.3f} | "
              f"1st ball of chase -> {after:.3f}   jump {after - before:+.3f}")


def main():
    df = load_training_rows()
    train_matches, test_matches = split_by_match(df)
    print(f"Matches: {len(train_matches)} train, {len(test_matches)} test "
          f"(split by match, so no ball of a test match is ever seen in training)")

    in_test = df["match_id"].isin(test_matches)

    # (a) chase model: innings 2, only states where the chase is still alive.
    chase = df[(df["innings"] == 2) & ~chase_is_over(df)]
    Xc, yc = chase_features(chase)[CHASE_FEATURES], chase["batting_side_won"]
    chase_results, chase_best = train_pair(
        "chase model (innings 2)",
        Xc[~in_test[chase.index]], yc[~in_test[chase.index]],
        Xc[in_test[chase.index]], yc[in_test[chase.index]],
        CHASE_MONOTONIC,
    )

    # (b) first-innings model: the batting side IS the team batting first.
    first = df[df["innings"] == 1]
    Xf, yf = first_features(first)[FIRST_FEATURES], first["batting_side_won"]
    first_results, first_best = train_pair(
        "first-innings model",
        Xf[~in_test[first.index]], yf[~in_test[first.index]],
        Xf[in_test[first.index]], yf[in_test[first.index]],
        FIRST_MONOTONIC,
    )

    MODELS_DIR.mkdir(parents=True, exist_ok=True)
    joblib.dump(chase_results[chase_best]["model"], MODELS_DIR / "chase.joblib")
    joblib.dump(first_results[first_best]["model"], MODELS_DIR / "first_innings.joblib")
    # Later steps (thresholds, simulation checks) must only use matches the models never saw.
    (MODELS_DIR / "split.json").write_text(
        json.dumps({"seed": SEED, "test_matches": sorted(test_matches)}, indent=1) + "\n", encoding="utf-8"
    )

    plot_calibration([
        ("(a) chase model, innings 2", yc[in_test[chase.index]], chase_results),
        ("(b) first-innings model", yf[in_test[first.index]], first_results),
    ])

    metrics = {
        name: {
            "kept": best,
            **{kind: {"log_loss": round(r["log_loss"], 4), "brier": round(r["brier"], 4)} for kind, r in results.items()},
        }
        for name, results, best in [("chase", chase_results, chase_best), ("first_innings", first_results, first_best)]
    }
    (REPORTS_DIR / "wp_metrics.json").write_text(json.dumps(metrics, indent=2) + "\n", encoding="utf-8")
    print(f"\nSaved models to ml/models/, plot to ml/reports/calibration.png")

    models = load_models()
    print_sanity_states(models)
    print_innings_break_jumps(df, test_matches, models)


if __name__ == "__main__":
    main()
