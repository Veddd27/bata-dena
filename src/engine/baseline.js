// The "normal score app" on the left phone: it buzzes on every wicket, every 50 and 100, the
// end of the first innings and the result. No cooldown, no budget, no idea what the fan cares
// about. That is the honest comparison: the same events most score apps alert on today.
//
// It's built from the same trigger code as Bata Dena, just with fixed rules and no policy,
// so any difference between the two phones comes from the fan's request and the policy, not
// from two different ways of reading the match.

import { evaluate } from "./triggers.js";

/** @typedef {import("./types.js").Match} Match */

/** @type {import("./types.js").Rule[]} */
const BASELINE_RULES = [
  { kind: "every", event: "wicket", urgency: "come_now" },
  { kind: "every", event: "milestone", urgency: "come_now" },
  { kind: "phase", phase: "innings_break", urgency: "come_now" },
  { kind: "phase", phase: "result", urgency: "come_now" },
];

/**
 * Every ping the normal app sends during the match, in ball order.
 * @param {Match} match
 * @returns {import("./triggers.js").Ping[]}
 */
const baselinePings = (match) => {
  if (!match?.balls?.length) throw new Error("baselinePings: match has no balls");
  const ctx = { match };
  return match.balls.flatMap((ball, i) => evaluate(BASELINE_RULES, ball, match.balls[i - 1] ?? null, ctx));
};

export { BASELINE_RULES, baselinePings };
