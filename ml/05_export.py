"""Export the 3 demo matches for the web app, in the exact contract shape from CLAUDE.md.

Reads  ml/data/processed/deliveries.parquet, ml/data/raw/<competition>/<id>.json (squads, result),
       ml/demo_matches.json, ml/models/*
Writes public/data/matches/<id>.json, public/data/matches/index.json, ml/reports/<id>_drama.png

Usage (from the repo root):
    ml\\.venv\\Scripts\\python ml/05_export.py
"""

import json
from datetime import datetime, timedelta
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd

from simulate import build_wp_grid, load_outcome_cumprobs, simulate_states
from wp import load_models, wp_first_frame

ML_DIR = Path(__file__).parent
REPO = ML_DIR.parent
DELIVERIES = ML_DIR / "data" / "processed" / "deliveries.parquet"
RAW_DIR = ML_DIR / "data" / "raw"
MATCHES_DIR = REPO / "public" / "data" / "matches"
REPORTS_DIR = ML_DIR / "reports"
SEED = 11

MINUTES_PER_OVER = 4
INNINGS_BREAK_MINUTES = 15
MAX_FILE_BYTES = 1_000_000

# What the app shows before a match starts. Teasers set the scene but must never hint at the
# result: the whole product is about not spoiling what the fan hasn't seen yet.
DEMO_META = {
    "ind-pak-2022": {
        "title": "India v Pakistan, T20 World Cup 2022",
        "startIST": "13:30",
        "teaser": "Arch-rivals open their World Cup in front of a packed MCG.",
    },
    "mi-csk-2019-final": {
        "title": "Mumbai Indians v Chennai Super Kings, IPL 2019 final",
        "startIST": "19:30",
        "teaser": "The IPL's two most successful sides meet in the final in Hyderabad.",
    },
    "ind-sa-2024-final": {
        "title": "India v South Africa, T20 World Cup 2024 final",
        "startIST": "20:00",
        "teaser": "Two unbeaten teams, one trophy: the World Cup final in Barbados.",
    },
}

# Dismissals credited to the bowler on a scorecard (run outs and retirements are not).
BOWLER_WICKETS = {"bowled", "caught", "caught and bowled", "lbw", "stumped", "hit wicket"}

BALL_KEYS = [
    "i", "innings", "over", "ballInOver", "legal", "clock", "batter", "nonStriker", "bowler",
    "runs", "extras", "extraType", "wicket", "score", "wickets", "legalBalls", "target",
    "batters", "bowlers", "wpFirst", "swing", "chaiRisk",
]
MATCH_KEYS = ["id", "title", "venue", "date", "startIST", "battingFirst", "chasing", "squads", "result", "balls"]


def clock(start, minutes):
    return (start + timedelta(minutes=minutes)).strftime("%H:%M")


def charged_to_bowler(row):
    """Runs a bowler concedes: everything off the bat, plus wides and the no-ball penalty.
    Byes and leg-byes are the keeper's/fielders' fault, so they are not charged."""
    kind = row["extra_type"] or ""
    if "wides" in kind:
        return row["runs_total"]
    if "noballs" in kind:
        # The no-ball penalty is 1; any further extras on it are byes or leg-byes.
        return row["runs_batter"] + 1
    return row["runs_batter"]


def build_balls(match, meta):
    """Walk the match ball by ball, carrying batting and bowling figures forward."""
    start = datetime.strptime(meta["startIST"], "%H:%M")
    balls = []
    innings_start_minutes = 0

    for innings in (1, 2):
        rows = match[match["innings"] == innings]
        batters, bowlers = {}, {}
        legal_before = 0

        for row in rows.to_dict("records"):
            # Clock at the moment the ball is bowled: 4 minutes per over, spread across its balls.
            minutes = innings_start_minutes + legal_before * MINUTES_PER_OVER / 6

            for name in (row["batter"], row["non_striker"]):
                batters.setdefault(name, {"runs": 0, "balls": 0})
            # A wide is not a ball faced; a no-ball is (the batter could hit it).
            batters[row["batter"]]["runs"] += row["runs_batter"]
            batters[row["batter"]]["balls"] += int("wides" not in (row["extra_type"] or ""))

            figures = bowlers.setdefault(row["bowler"], {"balls": 0, "runs": 0, "wickets": 0})
            figures["balls"] += int(row["legal"])
            figures["runs"] += charged_to_bowler(row)

            wicket = None
            if row["wickets_on_ball"] > 0:
                wicket = {
                    "playerOut": row["player_out"],
                    "kind": row["wicket_kind"],
                    "fielders": row["fielders"].split(", ") if row["fielders"] else [],
                }
                figures["wickets"] += int(row["wicket_kind"] in BOWLER_WICKETS)

            balls.append({
                "i": len(balls),
                "innings": innings,
                "over": int(row["over"]),
                "ballInOver": int(row["ball_in_over"]),
                "legal": bool(row["legal"]),
                "clock": clock(start, minutes),
                "batter": row["batter"],
                "nonStriker": row["non_striker"],
                "bowler": row["bowler"],
                "runs": int(row["runs_batter"]),
                "extras": int(row["runs_extras"]),
                "extraType": row["extra_type"],
                "wicket": wicket,
                "score": int(row["score"]),
                "wickets": int(row["wickets"]),
                "legalBalls": int(row["legal_balls"]),
                "target": None if innings == 1 else int(row["target"]),
                # Copies, because the running dicts keep changing after this ball.
                "batters": {name: dict(stats) for name, stats in batters.items()},
                "bowlers": {name: dict(stats) for name, stats in bowlers.items()},
                "wpFirst": round(float(row["wp_first"]), 4),
                "swing": round(float(row["swing"]), 4),
                "chaiRisk": round(float(row["chai_risk"]), 4),
            })
            legal_before += int(row["legal"])

        innings_start_minutes += legal_before * MINUTES_PER_OVER / 6 + INNINGS_BREAK_MINUTES

    return balls


def margin(outcome):
    by = outcome.get("by", {})
    for unit in ("runs", "wickets"):
        if unit in by:
            n = by[unit]
            return f"{n} {unit if n != 1 else unit[:-1]}"
    return None


def plot_drama(our_id, title, match):
    x = np.arange(len(match))
    break_at = int((match["innings"] == 1).sum()) - 0.5
    fig, (top, bottom) = plt.subplots(2, 1, figsize=(11, 6), sharex=True, height_ratios=[3, 2])

    top.plot(x, match["wp_first"], color="#2563eb", linewidth=1.5)
    top.axhline(0.5, color="grey", linewidth=0.8, linestyle=":")
    top.set_ylim(0, 1)
    top.set_ylabel(f"wpFirst\n(chance {match['batting_team'].iloc[0]} wins)")
    top.set_title(title)

    bottom.plot(x, match["swing"], color="#dc2626", linewidth=1.2)
    bottom.set_ylabel("swing\n(expected wp move, next 6 balls)")
    bottom.set_xlabel("ball index (every delivery, including wides and no-balls)")

    for ax in (top, bottom):
        ax.axvline(break_at, color="black", linestyle="--", linewidth=1)
    top.text(break_at, 0.97, " innings break", va="top", fontsize=9)

    fig.tight_layout()
    fig.savefig(REPORTS_DIR / f"{our_id}_drama.png", dpi=110)
    plt.close(fig)


def check_match_file(path, doc):
    """The checks from the feature prompt, as hard asserts: a broken file must never ship."""
    assert list(doc.keys()) == MATCH_KEYS, f"{path.name}: match keys {list(doc.keys())}"
    for ball in doc["balls"]:
        missing = [key for key in BALL_KEYS if key not in ball]
        assert not missing, f"{path.name} ball {ball['i']}: missing {missing}"
    size = path.stat().st_size
    assert size < MAX_FILE_BYTES, f"{path.name}: {size:,} bytes"
    return size


def main():
    demo = json.loads((ML_DIR / "demo_matches.json").read_text(encoding="utf-8"))
    df = pd.read_parquet(DELIVERIES)
    df["target"] = df["target"].astype(float)

    models = load_models()
    grid = build_wp_grid(models)
    cumprobs = load_outcome_cumprobs()
    rng = np.random.default_rng(SEED)

    MATCHES_DIR.mkdir(parents=True, exist_ok=True)
    index = []
    print("Exporting demo matches")
    for our_id, info in demo.items():
        meta = DEMO_META[our_id]
        match = df[df["match_id"] == info["cricsheet_id"]].reset_index(drop=True)
        for column in ["batter", "non_striker", "bowler", "batting_team", "player_out", "wicket_kind", "extra_type"]:
            match[column] = match[column].astype(object).where(match[column].notna(), None)

        match["wp_first"] = wp_first_frame(match, models)
        match["swing"], match["chai_risk"] = simulate_states(match, grid, cumprobs, rng)

        raw = json.loads((RAW_DIR / info["competition"] / f"{info['cricsheet_id']}.json").read_text(encoding="utf-8"))
        batting_first = match.loc[match["innings"] == 1, "batting_team"].iloc[0]
        chasing = match.loc[match["innings"] == 2, "batting_team"].iloc[0]

        doc = {
            "id": our_id,
            "title": meta["title"],
            "venue": raw["info"]["venue"],
            "date": info["date"],
            "startIST": meta["startIST"],
            "battingFirst": batting_first,
            "chasing": chasing,
            "squads": raw["info"]["players"],
            "result": {"winner": raw["info"]["outcome"].get("winner"), "margin": margin(raw["info"]["outcome"])},
            "balls": build_balls(match, meta),
        }
        path = MATCHES_DIR / f"{our_id}.json"
        # Compact separators: the file is for machines, and every byte is downloaded on a phone.
        path.write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        size = check_match_file(path, doc)

        index.append({
            "id": our_id, "title": meta["title"], "date": info["date"],
            "teams": [batting_first, chasing], "teaser": meta["teaser"],
        })
        plot_drama(our_id, meta["title"], match)

        last = doc["balls"][-1]
        print(f"  {our_id:<18} {len(doc['balls'])} balls, {size / 1024:.0f} KB, clock {doc['balls'][0]['clock']}"
              f"-{last['clock']}, ends {last['score']}/{last['wickets']} chasing {last['target']}, "
              f"{doc['result']['winner']} by {doc['result']['margin']}")

        # Swing should rise as a chase reaches its last overs: fewer balls left, each one matters more.
        chase = match[match["innings"] == 2]
        early = chase.loc[chase["over"] < 15, "swing"].mean()
        late = chase.loc[chase["over"] >= 15, "swing"].mean()
        ok = late > early
        print(f"      swing in chase: overs 1-15 mean {early:.3f} -> overs 16-20 mean {late:.3f}  [{'PASS' if ok else 'FAIL'}]")
        assert ok, f"{our_id}: swing did not rise in the final overs"

    (MATCHES_DIR / "index.json").write_text(json.dumps(index, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print("\n[PASS] every ball has every contract key; every file is under 1 MB")
    print("Wrote public/data/matches/index.json and ml/reports/<id>_drama.png")


if __name__ == "__main__":
    main()
