// Decides whether a matching rule is worth interrupting the fan for. triggers.js says "this
// happened"; policy.js says "and it's OK to tell them now".
//
// The order of checks, cheapest-to-explain first:
//   1. once:      each rule fires once per player / threshold (drama re-arms once things calm down,
//                 or once swing has climbed `escalate` times since its last ping)
//   2. quiet:     before quiet.until only wake_up gets through, and only if allowWakeUp
//   3. snoozed:   the fan asked for 30 minutes off; only wake_up gets through
//   4. budget:    at most 6 pings a match; a fan who gets 20 stops reading them
//   5. cooldown:  nothing within N legal balls of the last ping, except wake_up (12 untuned)
// `cooldown` and `escalate` default to thresholds.tuning, set by hand on ind-pak-2022 only
// (see public/data/thresholds.json and scripts/eval.js).
// Nothing is mutated outside this file: replayPings() owns its state for one run.

import { DRAMA_PERCENTILE, evaluate } from "./triggers.js";

/** @typedef {import("./types.js").Match} Match */
/** @typedef {import("./types.js").Rule} Rule */
/** @typedef {import("./triggers.js").Ping} Ping */

const COOLDOWN_LEGAL_BALLS = 12;
const BUDGET = 6;
const URGENCY_RANK = { wake_up: 0, come_now: 1, glance: 2 };

/** "tell me when it matters": what Bata Dena watches for when the fan hasn't asked for anything. */
const DEFAULT_RULES = [{ kind: "drama", level: "high", side: null, direction: "any", urgency: "come_now" }];

/** "HH:MM" -> minutes since midnight. */
const minutes = (clock) => {
  const [h, m] = clock.split(":").map(Number);
  return h * 60 + m;
};

/** "HH:MM" plus some minutes, wrapping past midnight. Used for "Snooze 30 min". */
const addMinutes = (clock, extra) => {
  const total = (minutes(clock) + extra) % 1440;
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
};

/**
 * Is `clock` before `until`, counting from the match start? Counting from the start handles a
 * match that runs past midnight: "quiet until 00:30" from a 20:00 start covers 23:50 too.
 */
const inQuietHours = (clock, until, startIST) => {
  if (!until) return false;
  const start = minutes(startIST);
  const since = (t) => (minutes(t) - start + 1440) % 1440;
  return since(clock) < since(until);
};

/**
 * The once-per key. Two pings with the same key are the same news; only the first goes out.
 * Drama has no key here: it uses arming instead (see below).
 */
const onceKey = (ping, rule) => {
  const { reason } = ping;
  if (rule.kind === "every") return `${ping.ruleIndex}:${ping.ballIndex}:${reason.code}`;
  if (rule.kind === "player") return `${ping.ruleIndex}:${reason.player}:${reason.code}:${reason.runs ?? ""}`;
  return `${ping.ruleIndex}:${reason.code}`; // match_state crossing, phase
};

/**
 * Run the whole match through triggers + policy. Returns every ping that went out and every one
 * that was held back (with why), so the UI and the proof table can show both.
 *
 * Drama "fires once per threshold" the same way a match_state rule fires on a crossing: once it
 * pings, it stays quiet until swing drops back below the rule's own level, then may fire again.
 * Otherwise one long tense passage would ping every 12 balls and burn the budget. (Re-arming
 * only below p50 was tried: late in a chase swing rarely gets that low, so it went silent.)
 *
 * @param {Match} match
 * @param {Rule[]} rules
 * Snoozes ("Snooze 30 min" on a ping) work like quiet hours that start at a ball: from the ball
 * after `fromBall` until the clock reaches `until`, only wake_up gets through.
 *
 * @param {{ quiet?: { until: string | null, allowWakeUp: boolean }, snoozes?: { fromBall: number, until: string }[], thresholds: object, budget?: number, cooldown?: number }} options
 * @returns {{ delivered: Ping[], held: (Ping & { why: string })[] }}
 */
const replayPings = (
  match,
  rules,
  {
    quiet = { until: null, allowWakeUp: true },
    snoozes = [],
    thresholds,
    budget = BUDGET,
    cooldown = thresholds?.tuning?.cooldown ?? COOLDOWN_LEGAL_BALLS,
    escalate = thresholds?.tuning?.escalate ?? null,
  } = {},
) => {
  if (!match?.balls?.length) throw new Error("replayPings: match has no balls");
  const ctx = { match, thresholds };
  const delivered = [];
  const held = [];
  const fired = new Set();
  const dramaArmed = rules.map(() => true);
  const dramaLastSwing = rules.map(() => null); // swing when each drama rule last pinged
  let legalSoFar = 0; // across both innings, so a cooldown carries over the innings break
  let lastLegal = null;

  match.balls.forEach((ball, i) => {
    if (ball.legal) legalSoFar += 1;
    // Re-arm a drama rule once swing drops back under its own level, or (when tuned with
    // `escalate`) once it has climbed to `escalate` times what it was at the last ping. WHY the
    // second way: in a tight chase swing never drops back, so without it the fan hears nothing
    // from the 15th over to the end while the game gets steadily wilder.
    rules.forEach((rule, r) => {
      if (rule.kind !== "drama") return;
      const calmedDown = ball.swing < thresholds.swing[DRAMA_PERCENTILE[rule.level]];
      const climbed = escalate !== null && dramaLastSwing[r] !== null && ball.swing >= dramaLastSwing[r] * escalate;
      if (calmedDown || climbed) dramaArmed[r] = true;
    });

    const pings = evaluate(rules, ball, match.balls[i - 1] ?? null, ctx).sort(
      (a, b) => URGENCY_RANK[a.urgency] - URGENCY_RANK[b.urgency] || a.ruleIndex - b.ruleIndex,
    );

    pings.forEach((ping) => {
      const rule = rules[ping.ruleIndex];
      const key = rule.kind === "drama" ? null : onceKey(ping, rule);
      const wake = ping.urgency === "wake_up";
      let why = null;

      if (key ? fired.has(key) : !dramaArmed[ping.ruleIndex]) why = "already_told";
      else if (inQuietHours(ball.clock, quiet.until, match.startIST) && !(wake && quiet.allowWakeUp)) why = "quiet_hours";
      else if (!wake && snoozes.some((s) => i > s.fromBall && inQuietHours(ball.clock, s.until, match.balls[s.fromBall].clock))) why = "snoozed";
      else if (delivered.length >= budget) why = "budget";
      else if (!wake && lastLegal !== null && legalSoFar - lastLegal < cooldown) why = "cooldown";

      if (why) {
        held.push({ ...ping, why });
        return;
      }
      if (key) fired.add(key);
      else {
        dramaArmed[ping.ruleIndex] = false;
        dramaLastSwing[ping.ruleIndex] = ball.swing;
      }
      lastLegal = legalSoFar;
      delivered.push(ping);
    });
  });

  return { delivered, held };
};

export { BUDGET, COOLDOWN_LEGAL_BALLS, DEFAULT_RULES, addMinutes, inQuietHours, replayPings };
