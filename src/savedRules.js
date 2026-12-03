// The fan's active rules per match, kept in localStorage (no database, no account).
// Everything read back is re-validated: storage can hold data from an older version of the
// app, or anything a curious user typed into DevTools.

import { isClockTime, validateRules } from "./engine/validate.js";
import { MAX_RULES } from "./engine/schema.js";

const EMPTY = { rules: [], quiet: { until: null, allowWakeUp: true }, echo: "" };
const keyFor = (matchId) => `bata-dena:rules:${matchId}`;

const loadSaved = (matchId, context) => {
  try {
    const saved = JSON.parse(localStorage.getItem(keyFor(matchId)) ?? "null");
    if (!saved) return EMPTY;
    const quietOk = saved.quiet && (saved.quiet.until === null || isClockTime(saved.quiet.until)) && typeof saved.quiet.allowWakeUp === "boolean";
    if (!validateRules(saved.rules, context).ok || !quietOk || typeof saved.echo !== "string") return EMPTY;
    return saved;
  } catch {
    return EMPTY; // private mode, quota, or broken JSON: start fresh rather than crash
  }
};

const save = (matchId, value) => {
  try {
    localStorage.setItem(keyFor(matchId), JSON.stringify(value));
  } catch {
    // Not fatal: the rules still work for this session.
  }
  return value;
};

/** Add a parse result's rules to what the fan already asked for (no duplicates, newest kept). */
const mergeResult = (current, result) => {
  const seen = new Set();
  const rules = [...current.rules, ...result.rules]
    .reverse()
    .filter((rule) => {
      const key = JSON.stringify(rule);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, MAX_RULES)
    .reverse();
  // A new quiet time replaces the old one; a request that doesn't mention one leaves it alone.
  const quiet = result.quiet.until !== null ? result.quiet : current.quiet;
  return { rules, quiet, echo: result.echo };
};

const removeRule = (current, index) => ({ ...current, rules: current.rules.filter((_, i) => i !== index) });

export { EMPTY, loadSaved, save, mergeResult, removeRule };
