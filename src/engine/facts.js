// Everything the narrator is allowed to say about a ping, and a template narration built only
// from it.
//
// Two rules shape this file:
//   - Nothing from after ballIndex. The facts are cut at the current ball, so a ping can never
//     spoil what happens next, however clever the model is.
//   - Every number is already in the form a fan would read: whole percentages, "17.2" overs,
//     "141/6". The model never has to compute anything (it's bad at it), and factcheck.js can
//     check every number in the output against this object.

import { BALLS_PER_INNINGS, ballLabel, battingTeam, eventsBetween, overNotation, scoreLine } from "./replay.js";
import { matchOver } from "./triggers.js";

/** @typedef {import("./types.js").Match} Match */
/** @typedef {import("./triggers.js").Ping} Ping */

const BALLS_PER_BOWLER = 24;
const pct = (x) => Math.round(x * 100);
const round1 = (x) => Math.round(x * 10) / 10;

/** Win chance for both teams as whole percentages that add up to 100. */
const winChances = (match, ball) => {
  const first = ball ? pct(ball.wpFirst) : 50;
  return { [match.battingFirst]: first, [match.chasing]: 100 - first };
};

/**
 * Overs inside the window, completed with all 6 legal balls in it. Only these can be called
 * "the best over": half an over isn't one.
 */
const completeOvers = (balls) => {
  const groups = new Map();
  balls.forEach((ball) => {
    const key = `${ball.innings}-${ball.over}`;
    const group = groups.get(key) ?? { innings: ball.innings, over: ball.over + 1, bowler: ball.bowler, runs: 0, wickets: 0, legal: 0 };
    group.runs += ball.runs + ball.extras;
    group.wickets += ball.wicket ? 1 : 0;
    group.legal += ball.legal ? 1 : 0;
    groups.set(key, group);
  });
  return [...groups.values()].filter((group) => group.legal === 6).map(({ legal, ...over }) => over);
};

/**
 * The reason from triggers.js, with decimals turned into what a fan reads.
 * swing 0.0724 -> expectedSwingPoints 7; win chance 0.53 -> 53.
 */
const readableReason = (reason) => {
  const out = {};
  Object.entries(reason).forEach(([key, value]) => {
    if (key === "swing") out.expectedSwingPoints = pct(value);
    else if (key === "threshold") return;
    else if (key === "from" || key === "to") out[`${key}WinChance`] = pct(value);
    else if (typeof value === "number" && !Number.isInteger(value)) out[key] = round1(value);
    else out[key] = value;
  });
  return out;
};

/**
 * @param {Match} match
 * @param {number} ballIndex the ball the ping fired on
 * @param {number} lastSeenIndex the ball of the fan's previous ping, or -1 if this is the first
 * @param {Ping & { rule: object }} ping the ping plus the rule that fired it
 */
const buildFacts = (match, ballIndex, lastSeenIndex, ping) => {
  if (!match?.balls?.[ballIndex]) throw new RangeError(`buildFacts: no ball ${ballIndex}`);
  if (!Number.isInteger(lastSeenIndex) || lastSeenIndex < -1 || lastSeenIndex >= ballIndex) {
    throw new RangeError(`buildFacts: lastSeenIndex ${lastSeenIndex} must be -1 or before ${ballIndex}`);
  }
  if (!ping?.rule || !ping?.reason) throw new Error("buildFacts: ping needs its rule and reason");

  const ball = match.balls[ballIndex];
  const lastSeen = lastSeenIndex === -1 ? null : match.balls[lastSeenIndex];
  const batting = battingTeam(ball, match);
  const bowling = batting === match.battingFirst ? match.chasing : match.battingFirst;

  const chase =
    ball.innings === 2
      ? {
          target: ball.target,
          runsNeeded: Math.max(0, ball.target - ball.score),
          ballsLeft: BALLS_PER_INNINGS - ball.legalBalls,
          requiredRate: ball.legalBalls < BALLS_PER_INNINGS ? round1(((ball.target - ball.score) * 6) / (BALLS_PER_INNINGS - ball.legalBalls)) : null,
        }
      : null;

  const batters = [ball.batter, ball.nonStriker].map((name) => ({
    name,
    runs: ball.batters[name]?.runs ?? 0,
    balls: ball.batters[name]?.balls ?? 0,
    ...(ball.wicket?.playerOut === name ? { out: ball.wicket.kind } : {}),
  }));

  const bowlerFigures = (name) => {
    const figures = ball.bowlers[name];
    return { name, overs: overNotation(figures.balls), runs: figures.runs, wickets: figures.wickets };
  };

  // What the fan missed: the slice after lastSeen, up to and including this ball.
  const missed = eventsBetween(match, lastSeenIndex, ballIndex);
  const window = match.balls.slice(lastSeenIndex + 1, ballIndex + 1);
  const overs = completeOvers(window);
  const byRuns = [...overs].sort((a, b) => b.runs - a.runs);

  const over = matchOver(ball, match);

  return {
    match: match.title,
    battingFirst: match.battingFirst,
    chasing: match.chasing,
    innings: ball.innings,
    batting,
    bowling,
    scoreLine: scoreLine(ball, match),
    score: `${ball.score}/${ball.wickets}`,
    overs: overNotation(ball.legalBalls),
    thisBall: ballLabel(ball),
    ...(chase ?? {}),
    batters,
    bowler: bowlerFigures(ball.bowler),
    bowlersOversLeft: Object.entries(ball.bowlers).map(([name, figures]) => ({
      name,
      oversLeft: overNotation(Math.max(0, BALLS_PER_BOWLER - figures.balls)),
    })),
    winChanceNow: winChances(match, ball),
    winChanceLastSeen: winChances(match, lastSeen),
    sinceLastSeen: {
      from: lastSeen ? `${lastSeen.innings === 1 ? "1st" : "2nd"} innings ${ballLabel(lastSeen)}` : "start of the match",
      runs: missed.runs,
      // The count is a number a fan reads ("2 wickets since"), so it must be a fact, not
      // something the narrator counts from the list (the fact-check test caught this).
      wicketCount: missed.wickets.length,
      wickets: missed.wickets.map(({ playerOut, kind, bowler, at, innings }) => ({ playerOut, kind, bowler, at, innings })),
      fours: missed.fours,
      sixes: missed.sixes,
      biggestOver: byRuns[0] ?? null,
      quietestOver: byRuns.length > 1 ? byRuns.at(-1) : null,
    },
    ping: { rule: ping.rule, urgency: ping.urgency, reason: readableReason(ping.reason) },
    // Only present once the match is actually over at this ball; otherwise there's no result to tell.
    ...(over ? { result: { winner: over.winner } } : {}),
  };
};

// ---------------------------------------------------------------------------------------------
// Tone and the template fallback.

// A few words that only appear in Hindi/Hinglish requests. The echo is written in the fan's own
// style (F5), so it's the best clue to how they want to be texted.
const HINGLISH_WORDS = ["toh", "dena", "bata", "dunga", "mein", "pe", "ka", "ki", "ke", "hai", "bula", "lena", "utha", "jab", "kar", "aaye", "har", "lunga", "bhai"];

/** "hinglish" or "english", from the fan's own words (or the echo of them). */
const toneFor = (text) => {
  const words = (text ?? "").toLowerCase().match(/[a-z]+/g) ?? [];
  return words.filter((word) => HINGLISH_WORDS.includes(word)).length >= 2 ? "hinglish" : "english";
};

/** Cut at a word boundary so a number is never chopped in half ("141" -> "14" would be a lie). */
const fit = (text, max) => {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), 1)).trimEnd()}…`;
};

const surname = (name) => name.split(" ").at(-1);

/** Why this ping, in a few words, from the reason only. */
const whyNow = (facts, tone) => {
  const r = facts.ping.reason;
  const hi = tone === "hinglish";
  switch (r.code) {
    case "walks_in":
      return hi ? `${r.player} batting karne aa gaye` : `${r.player} is walking out to bat`;
    case "reaches":
      return hi ? `${r.player} ne ${r.runs} paar kar liya` : `${r.player} has gone past ${r.runs}`;
    case "dismissed":
      return hi ? `${r.player} out ho gaye` : `${r.player} is out`;
    case "starts_bowling":
      return hi ? `${r.player} bowling pe aa gaye` : `${r.player} is on to bowl`;
    case "takes_wicket":
      return hi ? `${r.player} ne ${r.playerOut} ka wicket liya` : `${r.player} has got ${r.playerOut}`;
    case "match_state":
      return hi ? "jo situation aapne maangi thi, wahi aa gayi" : "the situation you asked about is here";
    case "drama":
      if (r.direction === "trouble") return hi ? `${r.side} mushkil mein hain` : `${r.side} are in trouble`;
      if (r.direction === "comeback") return hi ? `${r.side} wapas aa rahe hain` : `${r.side} are fighting back`;
      return hi ? "match palatne wala hai" : "the game is about to turn";
    case "innings_break":
      return hi ? "pehli innings khatam" : "the first innings is done";
    case "last_over":
      return hi ? "last over shuru" : "the last over is starting";
    case "super_over":
      return hi ? "super over!" : "it's going to a super over";
    case "result":
      if (!r.winner) return hi ? "match tie ho gaya" : "it's a tie";
      return hi ? `${r.winner} jeet gaye` : `${r.winner} have won`;
    case "wicket":
      return hi ? `${r.playerOut} out` : `${r.playerOut} is out`;
    case "boundary":
      return hi ? `${r.player} ka boundary` : `boundary for ${r.player}`;
    case "milestone":
      return hi ? `${r.player} ka ${r.runs}` : `${r.player} reaches ${r.runs}`;
    default:
      return hi ? "kuch hua hai" : "something happened";
  }
};

/**
 * A plain narration built only from the facts: used when the API is down, slow, or its answer
 * fails the fact-check twice. Every number is copied straight from `facts`, so it always passes.
 * @param {ReturnType<typeof buildFacts>} facts
 * @param {"english" | "hinglish"} tone
 */
const templateNarration = (facts, tone = "english") => {
  const hi = tone === "hinglish";
  const why = whyNow(facts, tone);
  const since = facts.sinceLastSeen;
  // On a wicket ball the dismissed batter is still listed (with `out`); don't send them back in.
  const [a, b] = [...facts.batters].sort((x, y) => Boolean(x.out) - Boolean(y.out));
  const chance = facts.winChanceNow[facts.batting];
  const before = facts.winChanceLastSeen[facts.batting];

  const runsLine = hi
    ? `${since.from} se: ${since.runs} runs, ${since.wicketCount} wicket`
    : `Since ${since.from}: ${since.runs} runs, ${since.wicketCount} wickets`;
  const lastWicket = since.wickets.at(-1);
  const wicketLine = lastWicket
    ? hi
      ? `Last wicket: ${lastWicket.playerOut} (${lastWicket.kind})`
      : `Last wicket: ${lastWicket.playerOut}, ${lastWicket.kind}`
    : hi
      ? `${since.fours} chauke, ${since.sixes} chhakke`
      : `${since.fours} fours and ${since.sixes} sixes`;
  const chanceLine = hi
    ? `${facts.batting} ka win chance ${before}% se ${chance}%`
    : `${facts.batting} win chance: ${before}% then, ${chance}% now`;

  const watch = facts.result
    ? hi
      ? "Match khatam. Highlights dekh lo."
      : "That's the match. Catch the highlights."
    : b.out
      ? hi
        ? `${surname(a.name)} ${a.runs} (${a.balls}) crease pe, naya batter aayega, ${surname(facts.bowler.name)} bowling`
        : `${surname(a.name)} ${a.runs} (${a.balls}) and a new batter, ${surname(facts.bowler.name)} bowling`
      : hi
        ? `${surname(a.name)} ${a.runs} (${a.balls}) aur ${surname(b.name)} crease pe, ${surname(facts.bowler.name)} bowling`
        : `${surname(a.name)} ${a.runs} (${a.balls}) with ${surname(b.name)}, ${surname(facts.bowler.name)} bowling`;

  return {
    title: fit(why.charAt(0).toUpperCase() + why.slice(1), 40),
    body: fit(`${facts.scoreLine}. ${hi ? "Abhi isliye" : "Why now"}: ${why}.`, 110),
    catchup: [fit(runsLine, 100), fit(wicketLine, 100), fit(chanceLine, 100)],
    watchNext: fit(watch, 100),
  };
};

// ---------------------------------------------------------------------------------------------
// Shared by the UI and scripts/precache.js, so both build exactly the same cache keys.

/** A rule as a stable string: same rule, same string, whatever order its keys came in. */
const ruleSignature = (rule) =>
  JSON.stringify(Object.fromEntries(Object.entries(rule).sort(([a], [b]) => a.localeCompare(b))));

/**
 * Cache key for one narration. Besides rule + ball it includes the tone and the ball the fan
 * last saw a ping on: the catch-up covers "since then", so the same ping after a different
 * earlier ping is a different text.
 */
const cacheKey = ({ rule, tone, lastSeen, ballIndex }) => `${tone}|${ruleSignature(rule)}|${lastSeen}>${ballIndex}`;

/**
 * Delivered pings with what the narrator needs: the rule that fired and where the fan last looked.
 * @param {Ping[]} delivered in ball order
 * @param {object[]} rules
 */
const withContext = (delivered, rules) =>
  delivered.map((ping, k) => ({ ...ping, rule: rules[ping.ruleIndex], lastSeen: k === 0 ? -1 : delivered[k - 1].ballIndex }));

export { buildFacts, cacheKey, ruleSignature, templateNarration, toneFor, withContext };
