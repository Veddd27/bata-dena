// The JSON Schema that OpenAI Structured Outputs (strict mode) must follow when it turns a fan's
// request into rules. Shapes: "Rule shapes" in CLAUDE.md.
//
// Strict mode has its own rules, which is why this looks verbose:
//   - every object lists EVERY property in `required` and sets additionalProperties: false
//   - "optional" values are required but nullable (e.g. runs: integer | null)
//   - a union of shapes is an `anyOf`, one branch per rule kind
// In return the model's output is guaranteed to parse and match this shape. It is NOT
// guaranteed to make sense (a 900-run target, a quiet time of "25:99"): that is validate.js's job.

const URGENCIES = ["glance", "come_now", "wake_up"];
const PLAYER_EVENTS = ["walks_in", "reaches", "dismissed", "starts_bowling", "takes_wicket"];
const METRICS = ["runs_needed", "balls_left", "required_rate", "wickets_lost", "score", "win_chance"];
const OPS = ["lt", "lte", "eq", "gte", "gt"];
const DRAMA_LEVELS = ["medium", "high", "extreme"];
const DIRECTIONS = ["any", "trouble", "comeback"];
const PHASES = ["innings_break", "last_over", "super_over", "result"];
const EVERY_EVENTS = ["wicket", "boundary", "milestone"];
const RULE_KINDS = ["player", "match_state", "drama", "phase", "every"];

// Sensible ranges for match_state numbers. win_chance is a percentage (0-100) for `team`.
const METRIC_RANGES = {
  runs_needed: [0, 400],
  balls_left: [0, 120],
  required_rate: [0, 36],
  wickets_lost: [0, 10],
  score: [0, 400],
  win_chance: [0, 100],
};

const MAX_RULES = 8;
const MAX_CONDITIONS = 4;

const object = (properties) => ({
  type: "object",
  additionalProperties: false,
  required: Object.keys(properties),
  properties,
});
const literal = (value) => ({ type: "string", enum: [value] });
const oneOf = (values) => ({ type: "string", enum: values });
const nullable = (schema) => ({ anyOf: [schema, { type: "null" }] });

/**
 * Build the response_format.json_schema for one match.
 *
 * Players and teams are enums of THIS match's squads, so the model physically cannot output a
 * name that isn't playing. A fan who asks about someone else gets a clarification instead.
 *
 * @param {{ players: string[], teams: string[] }} match
 */
const buildParseSchema = ({ players, teams }) => {
  // An empty enum is invalid JSON Schema; fall back to free text and let validate.js check it.
  const playerName = players.length ? oneOf(players) : { type: "string" };
  const teamName = teams.length ? oneOf(teams) : { type: "string" };

  const playerRule = object({
    kind: literal("player"),
    player: playerName,
    event: oneOf(PLAYER_EVENTS),
    runs: nullable({ type: "integer" }),
    urgency: oneOf(URGENCIES),
  });
  const matchStateRule = object({
    kind: literal("match_state"),
    team: teamName,
    conditions: {
      type: "array",
      items: object({ metric: oneOf(METRICS), op: oneOf(OPS), value: { type: "number" } }),
    },
    urgency: oneOf(URGENCIES),
  });
  const dramaRule = object({
    kind: literal("drama"),
    level: oneOf(DRAMA_LEVELS),
    side: nullable(teamName),
    direction: oneOf(DIRECTIONS),
    urgency: oneOf(URGENCIES),
  });
  const phaseRule = object({ kind: literal("phase"), phase: oneOf(PHASES), urgency: oneOf(URGENCIES) });
  const everyRule = object({ kind: literal("every"), event: oneOf(EVERY_EVENTS), urgency: oneOf(URGENCIES) });

  return {
    name: "bata_dena_rules",
    strict: true,
    // Property ORDER matters: the model writes the JSON top to bottom, one token at a time.
    // With `rules` first it committed to `rules: []` before working anything out (it then wrote
    // "Thala is MS Dhoni, I'll alert you" into clarification). Writing the echo first makes it
    // state what it understood, and the rules then follow from that.
    schema: object({
      echo: { type: "string" },
      clarification: nullable({ type: "string" }),
      rules: { type: "array", items: { anyOf: [playerRule, matchStateRule, dramaRule, phaseRule, everyRule] } },
      quiet: object({ until: nullable({ type: "string" }), allowWakeUp: { type: "boolean" } }),
    }),
  };
};

/**
 * The narrator's answer. Lengths (40 / 110 / 100) and "exactly 3 catch-up lines" are checked in
 * validate.js, which also feeds them back to the model on a retry.
 */
const NARRATION_SCHEMA = {
  name: "bata_dena_narration",
  strict: true,
  schema: object({
    title: { type: "string" },
    body: { type: "string" },
    catchup: { type: "array", items: { type: "string" } },
    watchNext: { type: "string" },
  }),
};

export {
  NARRATION_SCHEMA,
  URGENCIES,
  PLAYER_EVENTS,
  METRICS,
  OPS,
  DRAMA_LEVELS,
  DIRECTIONS,
  PHASES,
  EVERY_EVENTS,
  RULE_KINDS,
  METRIC_RANGES,
  MAX_RULES,
  MAX_CONDITIONS,
  buildParseSchema,
};
