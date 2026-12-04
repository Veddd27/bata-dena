// Runtime checks for anything we didn't write ourselves: model output, localStorage, request
// bodies. With no TypeScript this is the real safety net, and its error messages double as
// feedback for the model on a retry, so each one says WHERE the problem is and WHAT is allowed.

import {
  DIRECTIONS,
  DRAMA_LEVELS,
  EVERY_EVENTS,
  MAX_CONDITIONS,
  MAX_RULES,
  METRIC_RANGES,
  METRICS,
  OPS,
  PHASES,
  PLAYER_EVENTS,
  RULE_KINDS,
  URGENCIES,
} from "./schema.js";

const RULE_KEYS = {
  player: ["kind", "player", "event", "runs", "urgency"],
  match_state: ["kind", "team", "conditions", "urgency"],
  drama: ["kind", "level", "side", "direction", "urgency"],
  phase: ["kind", "phase", "urgency"],
  every: ["kind", "event", "urgency"],
};
const RESULT_KEYS = ["rules", "quiet", "echo", "clarification"];
const MAX_TEXT = 300;

const isPlainObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);

/** "HH:MM", 24-hour, 00:00 to 23:59. */
const isClockTime = (value) => typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);

/** Exactly these keys: a missing key is a bug, an extra one may be the model improvising. */
const checkKeys = (value, keys, path, errors) => {
  const missing = keys.filter((key) => !(key in value));
  const extra = Object.keys(value).filter((key) => !keys.includes(key));
  if (missing.length) errors.push(`${path}: missing ${missing.join(", ")}`);
  if (extra.length) errors.push(`${path}: unexpected ${extra.join(", ")}`);
};

const checkEnum = (value, allowed, path, errors) => {
  if (!allowed.includes(value)) errors.push(`${path}: "${value}" is not one of ${allowed.join(", ")}`);
};

const checkRule = (rule, path, { players, teams }, errors) => {
  if (!isPlainObject(rule)) {
    errors.push(`${path}: must be an object`);
    return;
  }
  if (!RULE_KINDS.includes(rule.kind)) {
    errors.push(`${path}.kind: "${rule.kind}" is not one of ${RULE_KINDS.join(", ")}`);
    return;
  }
  checkKeys(rule, RULE_KEYS[rule.kind], path, errors);
  checkEnum(rule.urgency, URGENCIES, `${path}.urgency`, errors);

  if (rule.kind === "player") {
    if (!players.includes(rule.player)) {
      errors.push(`${path}.player: "${rule.player}" is not in either squad; use the exact squad name`);
    }
    checkEnum(rule.event, PLAYER_EVENTS, `${path}.event`, errors);
    // runs only means something for "reaches" (a fifty, a hundred, ...).
    if (rule.event === "reaches") {
      if (!Number.isInteger(rule.runs) || rule.runs < 1 || rule.runs > 200) {
        errors.push(`${path}.runs: "reaches" needs a whole number of runs from 1 to 200`);
      }
    } else if (rule.runs !== null) {
      errors.push(`${path}.runs: must be null unless event is "reaches"`);
    }
  }

  if (rule.kind === "match_state") {
    if (!teams.includes(rule.team)) errors.push(`${path}.team: "${rule.team}" is not playing; use ${teams.join(" or ")}`);
    if (!Array.isArray(rule.conditions) || rule.conditions.length < 1 || rule.conditions.length > MAX_CONDITIONS) {
      errors.push(`${path}.conditions: needs 1 to ${MAX_CONDITIONS} conditions`);
    } else {
      rule.conditions.forEach((condition, c) => {
        const at = `${path}.conditions[${c}]`;
        if (!isPlainObject(condition)) {
          errors.push(`${at}: must be an object`);
          return;
        }
        checkKeys(condition, ["metric", "op", "value"], at, errors);
        checkEnum(condition.metric, METRICS, `${at}.metric`, errors);
        checkEnum(condition.op, OPS, `${at}.op`, errors);
        const [low, high] = METRIC_RANGES[condition.metric] ?? [0, 0];
        if (typeof condition.value !== "number" || !Number.isFinite(condition.value) || condition.value < low || condition.value > high) {
          errors.push(`${at}.value: ${condition.metric} must be a number from ${low} to ${high}`);
        }
      });
    }
  }

  if (rule.kind === "drama") {
    checkEnum(rule.level, DRAMA_LEVELS, `${path}.level`, errors);
    checkEnum(rule.direction, DIRECTIONS, `${path}.direction`, errors);
    if (rule.side !== null && !teams.includes(rule.side)) errors.push(`${path}.side: must be null or ${teams.join(" or ")}`);
    // "Trouble" or "comeback" only makes sense from one team's point of view.
    if (rule.direction !== "any" && rule.side === null) errors.push(`${path}.side: direction "${rule.direction}" needs a team`);
  }

  if (rule.kind === "phase") checkEnum(rule.phase, PHASES, `${path}.phase`, errors);
  if (rule.kind === "every") checkEnum(rule.event, EVERY_EVENTS, `${path}.event`, errors);
};

/**
 * Check a list of rules on its own: for presets and for rules saved in localStorage, which a
 * user (or an old version of the app) could have changed.
 * @param {unknown} rules
 * @param {{ players: string[], teams: string[] }} match
 * @returns {{ ok: boolean, errors: string[] }}
 */
const validateRules = (rules, match) => {
  const errors = [];
  if (!Array.isArray(rules)) return { ok: false, errors: ["rules: must be an array"] };
  if (rules.length > MAX_RULES) errors.push(`rules: at most ${MAX_RULES} rules`);
  rules.forEach((rule, r) => checkRule(rule, `rules[${r}]`, match, errors));
  return { ok: errors.length === 0, errors };
};

/**
 * Check a parse result ({ rules, quiet, echo, clarification }) against one match's squads.
 * @param {unknown} result
 * @param {{ players: string[], teams: string[] }} match
 * @returns {{ ok: boolean, errors: string[] }}
 */
const validateParseResult = (result, match) => {
  const errors = [];
  if (!isPlainObject(result)) return { ok: false, errors: ["result: must be an object"] };
  checkKeys(result, RESULT_KEYS, "result", errors);

  errors.push(...validateRules(result.rules, match).errors);

  if (!isPlainObject(result.quiet)) {
    errors.push("quiet: must be an object");
  } else {
    checkKeys(result.quiet, ["until", "allowWakeUp"], "quiet", errors);
    if (result.quiet.until !== null && !isClockTime(result.quiet.until)) {
      errors.push(`quiet.until: "${result.quiet.until}" must be null or a 24-hour time like "22:30"`);
    }
    if (typeof result.quiet.allowWakeUp !== "boolean") errors.push("quiet.allowWakeUp: must be true or false");
  }

  const hasRules = Array.isArray(result.rules) && result.rules.length > 0;
  if (typeof result.clarification !== "string" && result.clarification !== null) {
    errors.push("clarification: must be a string or null");
  }
  // Either we understood (rules, no question) or we didn't (a question, no rules). Never both.
  if (hasRules && result.clarification !== null) errors.push("clarification: must be null when there are rules");
  if (!hasRules && !result.clarification) errors.push("clarification: needed when there are no rules");

  if (typeof result.echo !== "string" || result.echo.length > MAX_TEXT) {
    errors.push(`echo: must be a string of at most ${MAX_TEXT} characters`);
  } else if (hasRules && !result.echo.startsWith("Got it:")) {
    errors.push('echo: must start with "Got it:"');
  }

  return { ok: errors.length === 0, errors };
};

/**
 * Check the body of POST /api/parse. The squads come from the browser, so they're untrusted too.
 * @returns {{ ok: boolean, errors: string[], value?: { text: string, matchId: string, squads: Record<string, string[]>, teams: string[] } }}
 */
const validateParseRequest = (body) => {
  const errors = [];
  if (!isPlainObject(body)) return { ok: false, errors: ["body: must be a JSON object"] };
  const text = typeof body.text === "string" ? body.text.trim() : "";
  if (!text) errors.push("text: required");
  if (text.length > MAX_TEXT) errors.push(`text: at most ${MAX_TEXT} characters`);
  if (typeof body.matchId !== "string" || !/^[a-z0-9-]{1,40}$/.test(body.matchId)) errors.push("matchId: required");
  if (!Array.isArray(body.teams) || body.teams.length !== 2 || !body.teams.every((t) => typeof t === "string" && t.length <= 40)) {
    errors.push("teams: must be the two team names");
  }
  const squadsOk =
    isPlainObject(body.squads) &&
    Object.keys(body.squads).length === 2 &&
    Object.values(body.squads).every(
      (names) => Array.isArray(names) && names.length <= 30 && names.every((n) => typeof n === "string" && n.length <= 60),
    );
  if (!squadsOk) errors.push("squads: must map each team to a list of player names");

  if (errors.length) return { ok: false, errors };
  return { ok: true, errors, value: { text, matchId: body.matchId, squads: body.squads, teams: body.teams } };
};

/** The squads of a loaded match, in the shape the validators and the schema expect. */
const matchContext = (match) => ({
  players: Object.values(match.squads).flat(),
  teams: [match.battingFirst, match.chasing],
});

// ---------------------------------------------------------------------------------------------
// Narration (F7). The strict schema guarantees the keys and types; the lengths are checked here
// because they're what makes it fit on a lock screen.

const NARRATION_LIMITS = { title: 40, body: 110, catchup: 100, watchNext: 100 };
const NARRATION_KEYS = ["title", "body", "catchup", "watchNext"];
const TONES = ["english", "hinglish"];
const MAX_FACTS_JSON = 8000;

const checkText = (value, max, path, errors) => {
  if (typeof value !== "string" || !value.trim()) errors.push(`${path}: must be a non-empty string`);
  else if (value.length > max) errors.push(`${path}: ${value.length} characters, max ${max}`);
};

/** @returns {{ ok: boolean, errors: string[] }} */
const validateNarration = (narration) => {
  const errors = [];
  if (!isPlainObject(narration)) return { ok: false, errors: ["narration: must be an object"] };
  checkKeys(narration, NARRATION_KEYS, "narration", errors);
  checkText(narration.title, NARRATION_LIMITS.title, "title", errors);
  checkText(narration.body, NARRATION_LIMITS.body, "body", errors);
  if (!Array.isArray(narration.catchup) || narration.catchup.length !== 3) errors.push("catchup: must be exactly 3 lines");
  else narration.catchup.forEach((line, i) => checkText(line, NARRATION_LIMITS.catchup, `catchup[${i}]`, errors));
  checkText(narration.watchNext, NARRATION_LIMITS.watchNext, "watchNext", errors);
  return { ok: errors.length === 0, errors };
};

/** POST /api/narrate body: { facts, tone }. Facts come from the browser, so cap their size. */
const validateNarrateRequest = (body) => {
  if (!isPlainObject(body)) return { ok: false, errors: ["body: must be a JSON object"] };
  const errors = [];
  if (!isPlainObject(body.facts) || !isPlainObject(body.facts.ping)) errors.push("facts: must be the object buildFacts returns");
  else if (JSON.stringify(body.facts).length > MAX_FACTS_JSON) errors.push(`facts: over ${MAX_FACTS_JSON} characters`);
  if (!TONES.includes(body.tone)) errors.push(`tone: must be ${TONES.join(" or ")}`);
  return errors.length ? { ok: false, errors } : { ok: true, value: { facts: body.facts, tone: body.tone } };
};

export {
  MAX_TEXT,
  NARRATION_LIMITS,
  TONES,
  isClockTime,
  matchContext,
  validateRules,
  validateParseResult,
  validateParseRequest,
  validateNarration,
  validateNarrateRequest,
};
