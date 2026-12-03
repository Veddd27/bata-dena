"""Turn every Cricsheet match into one row per delivery, with the running state AFTER each ball.

Reads  ml/data/raw/<competition>/*.json   (written by 01_download.py)
Writes ml/data/processed/deliveries.parquet
       ml/demo_matches.json               (our demo ids -> Cricsheet ids)

Usage (from the repo root):
    ml\\.venv\\Scripts\\python ml/02_build_states.py
"""

import json
import random
from pathlib import Path

import pandas as pd

ML_DIR = Path(__file__).parent
RAW_DIR = ML_DIR / "data" / "raw"
OUT_PATH = ML_DIR / "data" / "processed" / "deliveries.parquet"
DEMO_PATH = ML_DIR / "demo_matches.json"

T20_OVERS = 20
BALLS_PER_INNINGS = T20_OVERS * 6

# "Retired hurt" / "retired not out" are recorded as wickets in Cricsheet, but the batter is
# not out: the scorecard does not add them to the fall of wickets, so neither do we.
# ("Retired out" is a real dismissal and does count.)
NOT_DISMISSALS = {"retired hurt", "retired not out"}

# The three matches the demo replays: found by date + teams, then kept out of training.
DEMO_MATCHES = {
    "ind-pak-2022": {"date": "2022-10-23", "teams": {"India", "Pakistan"}},
    "mi-csk-2019-final": {"date": "2019-05-12", "teams": {"Mumbai Indians", "Chennai Super Kings"}},
    "ind-sa-2024-final": {"date": "2024-06-29", "teams": {"India", "South Africa"}},
}

COLUMNS = [
    # match
    "match_id", "date", "competition", "event", "venue", "teams",
    "winner", "result_type", "method", "overs_limit", "has_super_over",
    # delivery
    "innings", "batting_team", "bowling_team", "over", "ball_in_over", "legal",
    "batter", "non_striker", "bowler",
    "runs_batter", "runs_extras", "runs_total", "extra_type",
    "wicket_kind", "player_out", "fielders", "wickets_on_ball",
    # running state AFTER this ball
    "score", "wickets", "legal_balls", "target",
]


def match_meta(info):
    """Match-level fields, the same on every row of the match."""
    outcome = info["outcome"]

    # A tie is still decided by a super over ("eliminator") or, in two old games, a bowl-out.
    # We keep that winner, but the match is a tie for training purposes either way.
    winner = outcome.get("winner") or outcome.get("eliminator") or outcome.get("bowl_out")

    if outcome.get("result") == "no result":
        result_type = "no result"
    elif outcome.get("result") == "tie":
        result_type = "tie"
    else:
        result_type = "win"

    # Two Sri Lanka v West Indies T20Is (March 2020) say "overs": 50, but both were played as
    # 20-over games: a data error, so a T20 is never allowed to be longer than 20 overs.
    overs_limit = min(info.get("overs", T20_OVERS), T20_OVERS)

    return {
        "date": info["dates"][0],
        "event": info.get("event", {}).get("name"),
        "venue": info["venue"],
        "teams": " v ".join(info["teams"]),
        "winner": winner,
        "result_type": result_type,
        "method": outcome.get("method"),  # "D/L", "Awarded" or None
        "overs_limit": overs_limit,
    }


def extra_type_of(extras):
    """'wides', 'noballs', 'byes', 'legbyes', 'penalty', or a combo like 'noballs+byes'."""
    if not extras:
        return None
    order = ["wides", "noballs", "byes", "legbyes", "penalty"]
    return "+".join(kind for kind in order if kind in extras)


def innings_rows(innings_number, innings, teams, target):
    """Yield one dict per delivery of one innings, carrying the running state forward."""
    batting_team = innings["team"]
    bowling_team = next(team for team in teams if team != batting_team)

    score = 0
    wickets = 0
    legal_balls = 0

    for over in innings["overs"]:
        legal_in_over = 0
        for delivery in over["deliveries"]:
            extras = delivery.get("extras", {})
            # Wides and no-balls must be bowled again, so they add runs but not a ball.
            # Byes and leg-byes are ordinary legal balls that happen to score extras.
            legal = "wides" not in extras and "noballs" not in extras

            # Cricket notation: a wide at 0.5 is followed by the re-bowled ball, also 0.5.
            # We number it ourselves instead of trusting the file's label.
            ball_in_over = legal_in_over + 1

            # A run-out off a no-ball is still a wicket: dismissals are counted from the
            # wickets list no matter whether the ball was legal.
            all_wickets = delivery.get("wickets", [])
            dismissals = [w for w in all_wickets if w["kind"] not in NOT_DISMISSALS]
            # Describe the first real dismissal; fall back to a retirement if that's all there is.
            shown = (dismissals or all_wickets or [None])[0]

            runs = delivery["runs"]
            score += runs["total"]
            wickets += len(dismissals)
            if legal:
                legal_balls += 1
                legal_in_over += 1

            yield {
                "innings": innings_number,
                "batting_team": batting_team,
                "bowling_team": bowling_team,
                "over": over["over"],
                "ball_in_over": ball_in_over,
                "legal": legal,
                "batter": delivery["batter"],
                "non_striker": delivery["non_striker"],
                "bowler": delivery["bowler"],
                "runs_batter": runs["batter"],
                "runs_extras": runs["extras"],
                "runs_total": runs["total"],
                "extra_type": extra_type_of(extras),
                "wicket_kind": shown["kind"] if shown else None,
                "player_out": shown["player_out"] if shown else None,
                "fielders": ", ".join(f.get("name", "?") for f in shown.get("fielders", [])) if shown else None,
                "wickets_on_ball": len(dismissals),
                "score": score,
                "wickets": wickets,
                "legal_balls": legal_balls,
                "target": target,
            }


def penalty_runs(innings):
    """Penalty runs awarded outside any delivery (Cricsheet stores them on the innings)."""
    extra = innings.get("penalty_runs", {})
    return extra.get("pre", 0) + extra.get("post", 0)


def match_rows(path, competition):
    match = json.loads(path.read_text(encoding="utf-8"))
    info = match["info"]
    meta = match_meta(info)
    meta["match_id"] = path.stem
    meta["competition"] = competition

    # Super-over innings are a separate mini-game with its own rules: dropped, but remembered.
    regular = [inn for inn in match["innings"] if not inn.get("super_over")]
    meta["has_super_over"] = len(regular) < len(match["innings"])

    rows = []
    first_innings_total = None
    for number, innings in enumerate(regular[:2], start=1):
        if number == 1:
            target = None
        elif "target" in innings:
            target = innings["target"]["runs"]
        else:
            target = first_innings_total + 1

        innings_part = list(innings_rows(number, innings, info["teams"], target))
        rows.extend({**meta, **row} for row in innings_part)

        if number == 1:
            last_score = innings_part[-1]["score"] if innings_part else 0
            first_innings_total = last_score + penalty_runs(innings)

    # Reduced overs: either the whole match was shortened, or the chase was given fewer overs.
    target_overs = min((inn["target"].get("overs", T20_OVERS) for inn in regular if "target" in inn), default=T20_OVERS)
    meta["reduced"] = meta["overs_limit"] < T20_OVERS or target_overs < T20_OVERS

    # An umpire occasionally miscounts and a seventh legal ball is bowled (Cricsheet flags it
    # in "miscounted_overs"). That ball really happened, so we keep it, but it can push an
    # innings past 120 balls and make "balls left" negative, so the match stays out of training.
    meta["long_over"] = any(
        int(details["balls"]) > 6
        for inn in regular
        for details in inn.get("miscounted_overs", {}).values()
    )

    return rows, match, meta


def find_demo_ids(matches):
    """matches: {match_id: (competition, info)}. Returns {our_id: {...}} with exactly one hit each."""
    found = {}
    for our_id, wanted in DEMO_MATCHES.items():
        hits = [
            (match_id, competition, info)
            for match_id, (competition, info) in matches.items()
            if info["dates"][0] == wanted["date"] and set(info["teams"]) == wanted["teams"]
        ]
        if len(hits) != 1:
            raise SystemExit(f"Expected exactly one match for {our_id}, found {len(hits)}")
        match_id, competition, info = hits[0]
        found[our_id] = {
            "cricsheet_id": match_id,
            "competition": competition,
            "date": wanted["date"],
            "teams": info["teams"],
            "venue": info["venue"],
            "event": info.get("event", {}).get("name"),
        }
    return found


def exclusion_reason(meta, demo_ids):
    """Why a match is kept out of training, or None. The first matching reason wins.

    `meta` must hold plain Python values (from match_rows), not a pandas row: pandas turns a
    missing method into NaN, and NaN is truthy, which once marked every match as D/L."""
    if meta["result_type"] == "no result":
        return "no result"
    if meta["method"] == "Awarded":
        return "awarded"
    if meta["method"] is not None or meta["reduced"]:
        return "D/L or reduced overs"
    if meta["result_type"] == "tie":
        return "tie"
    if meta["long_over"]:
        return "7-ball over"
    if meta["match_id"] in demo_ids:
        return "demo match"
    return None


def sanity_checks(df, raw_matches):
    """Print pass/fail checks. The totals are compared with numbers the parser did NOT compute
    (the file's own target and the official result margin), so a bug can't hide by agreeing with itself."""
    print("\nSanity checks")
    last = df.groupby(["match_id", "innings"]).tail(1).set_index(["match_id", "innings"])
    sums = df.groupby(["match_id", "innings"])["runs_total"].sum()

    # 1. For 30 random matches, the running score at the last ball equals the sum of runs_total,
    #    and the first-innings total agrees with the target written in the file.
    rng = random.Random(42)
    sample = rng.sample(sorted(df["match_id"].unique()), 30)
    running_ok = all(last.loc[(m, i), "score"] == sums.loc[(m, i)] for m, i in sums.index if m in sample)

    target_checked, target_bad = 0, []
    margin_checked, margin_bad = 0, []
    for match_id in sample:
        match = raw_matches[match_id]
        regular = [inn for inn in match["innings"] if not inn.get("super_over")]
        if len(regular) < 2 or "target" not in regular[1]:
            continue
        first_total = last.loc[(match_id, 1), "score"] + penalty_runs(regular[0])
        file_target = regular[1]["target"]
        # Under D/L the file's target is a revised number, not first innings + 1.
        if not match["info"]["outcome"].get("method"):
            target_checked += 1
            if first_total + 1 != file_target["runs"]:
                target_bad.append(match_id)
        # Second innings against the official margin: "won by N runs" means the chase fell
        # N short of (target - 1); "won by N wickets" means the chase reached the target.
        by = match["info"]["outcome"].get("by", {})
        second = last.loc[(match_id, 2)] if (match_id, 2) in last.index else None
        if second is not None and not match["info"]["outcome"].get("method"):
            second_total = second["score"] + penalty_runs(regular[1])
            if "runs" in by:
                margin_checked += 1
                if file_target["runs"] - 1 - second_total != by["runs"]:
                    margin_bad.append(match_id)
            elif "wickets" in by:
                margin_checked += 1
                if second_total < file_target["runs"] or 10 - second["wickets"] != by["wickets"]:
                    margin_bad.append(match_id)

    report("30 matches: final score == sum of runs_total (every innings)", running_ok)
    report(f"30 matches: 1st-innings total + 1 == file target ({target_checked} checked)", not target_bad, target_bad)
    report(f"30 matches: 2nd innings agrees with the result margin ({margin_checked} checked)", not margin_bad, margin_bad)

    # 2 + 3. Cheap enough to run on every innings, not just the sample.
    # 7-ball overs are real (see match_rows), so the 120-ball rule is checked on the innings the
    # model will train on, and the known exceptions are counted separately.
    eligible = last[last["train_eligible"]]
    too_long = eligible[eligible["legal_balls"] > BALLS_PER_INNINGS]
    report("train-eligible innings: no more than 120 legal balls", too_long.empty, list(too_long.index[:5]))
    known = last[(last["legal_balls"] > BALLS_PER_INNINGS) & (last["exclude_reason"] == "7-ball over")]
    print(f"         (known: {len(known)} innings with an umpire's 7-ball over, excluded from training)")
    too_many = last[last["wickets"] > 10]
    report("all innings: wickets never exceed 10", too_many.empty, list(too_many.index[:5]))


def report(label, ok, examples=None):
    print(f"  [{'PASS' if ok else 'FAIL'}] {label}" + (f"  e.g. {examples[:5]}" if not ok and examples else ""))


def main():
    rows = []
    raw_matches = {}
    infos = {}
    metas = []
    for competition_dir in sorted(p for p in RAW_DIR.iterdir() if p.is_dir()):
        files = sorted(competition_dir.glob("*.json"))
        print(f"{competition_dir.name}: {len(files)} files")
        for path in files:
            match_part, match, meta = match_rows(path, competition_dir.name)
            rows.extend(match_part)
            raw_matches[path.stem] = match
            infos[path.stem] = (competition_dir.name, match["info"])
            metas.append(meta)

    demo = find_demo_ids(infos)
    DEMO_PATH.write_text(json.dumps(demo, indent=2) + "\n", encoding="utf-8")

    # Per-match flags, decided on plain Python values and then joined onto every row.
    demo_ids = {d["cricsheet_id"] for d in demo.values()}
    for meta in metas:
        meta["exclude_reason"] = exclusion_reason(meta, demo_ids)
    matches = pd.DataFrame(metas)[["match_id", "reduced", "long_over", "exclude_reason"]]

    df = pd.DataFrame(rows, columns=COLUMNS).merge(matches, on="match_id")
    df["train_eligible"] = df["exclude_reason"].isna()

    # Repeated strings (teams, players, venues) compress far better as categories.
    for column in ["competition", "event", "venue", "teams", "winner", "result_type", "method", "batting_team",
                   "bowling_team", "batter", "non_striker", "bowler", "extra_type", "wicket_kind", "player_out",
                   "exclude_reason"]:
        df[column] = df[column].astype("category")

    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    df.to_parquet(OUT_PATH, index=False)

    # Matches with no deliveries at all (abandoned without a ball) never reach the table.
    no_balls = len(raw_matches) - df["match_id"].nunique()
    print(f"\nMatches:    {len(raw_matches)}  ({no_balls} had no deliveries at all)")
    print(f"Deliveries: {len(df):,}")
    print(f"Saved:      {OUT_PATH.relative_to(ML_DIR.parent)}  ({OUT_PATH.stat().st_size / 1e6:.1f} MB)")

    print("\nExcluded from training (first reason that applies):")
    for reason, count in matches["exclude_reason"].value_counts().items():
        print(f"  {reason:<22} {count}")
    print(f"  {'total excluded':<22} {matches['exclude_reason'].notna().sum()}")
    print(f"  {'train-eligible':<22} {matches['exclude_reason'].isna().sum()}")
    print(f"  super-over innings dropped from {int(df.drop_duplicates('match_id')['has_super_over'].sum())} matches")

    sanity_checks(df, raw_matches)

    print("\nDemo matches (saved to ml/demo_matches.json):")
    for our_id, d in demo.items():
        print(f"  {our_id:<18} -> {d['cricsheet_id']:<8} {d['date']}  {' v '.join(d['teams'])}, {d['venue']}")


if __name__ == "__main__":
    main()
