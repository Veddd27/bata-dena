// The proof table: does Bata Dena tell the fan about the big moments in time, with fewer pings?
//
//   node scripts/eval.js     reads labels/<id>.json, writes public/data/eval.json, prints markdown
//
// For each match it replays (a) the normal score app (baseline.js) and (b) Bata Dena with the
// default request "tell me when it matters", through the same triggers + policy as the UI.
// Each human-labelled big moment is then scored against each app's pings, counted in LEGAL balls
// (wides and no-balls don't move the count, same as the match state):
//   in time  a ping arrived 1 to 12 legal balls BEFORE the moment (the fan could get back to see it)
//   late     no ping in time, but one came at the moment or up to 6 legal balls after it
//   missed   neither
// The labels are written by a human from the highlights and never generated or edited here.
// Everything is deterministic (no randomness, no timestamps), so a second run gives identical output.

import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { baselinePings } from "../src/engine/baseline.js";
import { DEFAULT_RULES, replayPings } from "../src/engine/policy.js";
import { findBall } from "../src/engine/replay.js";

const ROOT = new URL("../", import.meta.url);
const IN_TIME_MAX = 12; // legal balls before the moment
const LATE_MAX = 6; // legal balls after the moment
const TUNING_MATCH = "ind-pak-2022"; // the only match thresholds may be tuned on (CLAUDE.md)

const readJson = async (url) => JSON.parse(await readFile(url, "utf8"));

/** Legal balls bowled in the match up to and including each ball (both innings, one count). */
const legalPositions = (match) => {
  let count = 0;
  return match.balls.map((ball) => (count += ball.legal ? 1 : 0));
};

/**
 * Score one app's pings against the labelled moments.
 * @param {object} match
 * @param {{ ballIndex: number }[]} pings
 * @param {{ innings: number, at: string, what: string }[]} moments
 */
const scoreMoments = (match, pings, moments) => {
  const legal = legalPositions(match);
  const pingPositions = pings.map((ping) => legal[ping.ballIndex]);

  const scored = moments.map((moment) => {
    const ballIndex = findBall(match, moment.innings, moment.at);
    if (ballIndex < 0) throw new Error(`${match.id}: label "${moment.innings}:${moment.at}" (${moment.what}) is not a ball in this match`);
    const at = legal[ballIndex];
    // How many legal balls before (+) or after (-) the moment each ping came.
    const leads = pingPositions.map((position) => at - position);
    const inTime = leads.filter((lead) => lead >= 1 && lead <= IN_TIME_MAX);
    const late = leads.filter((lead) => lead <= 0 && lead >= -LATE_MAX);
    const verdict = inTime.length ? "in_time" : late.length ? "late" : "missed";
    // The best lead for "in time" is the latest ping before it (closest to the action).
    const lead = verdict === "in_time" ? Math.min(...inTime) : verdict === "late" ? Math.max(...late) : null;
    return { ...moment, ballIndex, verdict, leadBalls: lead };
  });

  // A ping is "unrelated" if no labelled moment came within the in-time window after it, or at
  // most LATE_MAX balls before it: it interrupted the fan for nothing a human called big.
  const momentPositions = scored.map((moment) => legal[moment.ballIndex]);
  const unrelated = pingPositions.filter(
    (position) => !momentPositions.some((at) => at - position <= IN_TIME_MAX && position - at <= LATE_MAX),
  ).length;

  const count = (verdict) => scored.filter((moment) => moment.verdict === verdict).length;
  return { pings: pings.length, inTime: count("in_time"), late: count("late"), missed: count("missed"), unrelated, moments: scored };
};

/** Both apps on one match. */
const evaluateMatch = (match, moments, thresholds) => ({
  baseline: scoreMoments(match, baselinePings(match), moments),
  bataDena: scoreMoments(match, replayPings(match, DEFAULT_RULES, { thresholds }).delivered, moments),
});

const sum = (rows, key) => rows.reduce((total, row) => total + row[key], 0);
const totals = (rows) => ({
  pings: sum(rows, "pings"),
  inTime: sum(rows, "inTime"),
  late: sum(rows, "late"),
  missed: sum(rows, "missed"),
  unrelated: sum(rows, "unrelated"),
});

/** The table, as markdown for the README. */
const markdown = (report) => {
  const lines = [
    "| Match | App | Pings sent | In time | Late | Missed | Pings with no big moment near |",
    "| --- | --- | ---: | ---: | ---: | ---: | ---: |",
  ];
  const row = (label, app, r) => `| ${label} | ${app} | ${r.pings} | ${r.inTime} | ${r.late} | ${r.missed} | ${r.unrelated} |`;
  report.matches.forEach((m) => {
    const label = `${m.title} (${m.moments} moments${m.id === TUNING_MATCH ? ", tuning match" : ""})`;
    lines.push(row(label, "Normal app", m.baseline), row("", "Bata Dena", m.bataDena));
  });
  lines.push(row(`**All matches** (${report.overall.moments} moments)`, "Normal app", report.overall.baseline));
  lines.push(row("", "Bata Dena", report.overall.bataDena));
  lines.push(row(`**Untouched matches only** (${report.untouched.moments} moments)`, "Normal app", report.untouched.baseline));
  lines.push(row("", "Bata Dena", report.untouched.bataDena));
  return lines.join("\n");
};

const main = async () => {
  const thresholds = await readJson(new URL("public/data/thresholds.json", ROOT));
  const index = await readJson(new URL("public/data/matches/index.json", ROOT));
  const matches = [];
  const skipped = [];

  for (const { id } of index) {
    const labelFile = new URL(`labels/${id}.json`, ROOT);
    if (!existsSync(labelFile)) {
      skipped.push(id);
      continue;
    }
    const moments = await readJson(labelFile);
    const match = await readJson(new URL(`public/data/matches/${id}.json`, ROOT));
    const { baseline, bataDena } = evaluateMatch(match, moments, thresholds);
    matches.push({ id, title: match.title, moments: moments.length, baseline, bataDena });
  }

  if (!matches.length) {
    console.error(`No labels yet: add labels/<id>.json for ${skipped.join(", ")} (written by a human from the highlights).`);
    process.exit(1);
  }

  const strip = ({ moments, ...rest }) => rest;
  const group = (list) => ({
    moments: sum(list, "moments"),
    baseline: totals(list.map((m) => m.baseline)),
    bataDena: totals(list.map((m) => m.bataDena)),
  });
  const report = {
    windows: { inTimeLegalBalls: [1, IN_TIME_MAX], lateLegalBalls: [0, LATE_MAX] },
    request: "tell me when it matters",
    rules: DEFAULT_RULES,
    // The tuning rule, recorded with the results so nobody has to take it on trust.
    tuning: {
      tunedOn: TUNING_MATCH,
      untouched: matches.map((m) => m.id).filter((id) => id !== TUNING_MATCH),
      parameters: thresholds.tuning ?? null,
      note: "Thresholds may only be tuned on ind-pak-2022; the other matches are reported as they came out.",
    },
    matches: matches.map((m) => ({ ...m, baseline: strip(m.baseline), bataDena: strip(m.bataDena), detail: { baseline: m.baseline.moments, bataDena: m.bataDena.moments } })),
    overall: group(matches),
    untouched: group(matches.filter((m) => m.id !== TUNING_MATCH)),
    missingLabels: skipped,
  };

  await writeFile(new URL("public/data/eval.json", ROOT), `${JSON.stringify(report, null, 2)}\n`);
  console.log(markdown(report));
  if (skipped.length) console.log(`\nNo labels yet for: ${skipped.join(", ")}`);
  console.log("\nwrote public/data/eval.json");
};

// Run only when called as a script, so the tests can import the scoring functions.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();

export { IN_TIME_MAX, LATE_MAX, evaluateMatch, legalPositions, markdown, scoreMoments };
