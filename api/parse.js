// POST /api/parse  { text, matchId, squads, teams }  ->  { rules, quiet, echo, clarification }
//
// Turns a fan's request ("Kohli aaye toh bata dena") into rules. The model only translates
// words into rules; deciding WHEN to ping is plain code (triggers.js + policy.js).
//
// Flow: Structured Outputs (strict schema) -> validate.js -> on failure, one retry with the
// errors appended -> on a second failure, a polite clarification. A request that can't be
// understood never breaks the app; it just asks the fan to say it differently.

import { buildParseSchema } from "../src/engine/schema.js";
import { MAX_TEXT, validateParseRequest, validateParseResult } from "../src/engine/validate.js";

const OPENAI_URL = "https://api.openai.com/v1/chat/completions";
const TIMEOUT_MS = 6000;
const MAX_OUTPUT_TOKENS = 400;

// Squad name -> what fans call them. Split per match below, because the model was unreliable at
// cross-checking a fixed nickname list against the squads by itself (it treated "Thala" as a
// description, and asked "which player?" about Bumrah when he simply wasn't playing).
const NICKNAMES = {
  "V Kohli": ["Kohli", "King", "VK", "Chiku"],
  "RG Sharma": ["Rohit", "Hitman"],
  "JJ Bumrah": ["Bumrah", "Boom", "Jassi"],
  "MS Dhoni": ["Dhoni", "Thala", "MSD"],
  "HH Pandya": ["Hardik"],
};

/** Facts the code knows for sure, so the model doesn't have to work them out. */
const nicknameLines = (players) => {
  const entries = Object.entries(NICKNAMES);
  const playing = entries.filter(([name]) => players.includes(name));
  const absent = entries.filter(([name]) => !players.includes(name));
  return [
    `NICKNAMES (these players ARE in this match; a nickname is a name, not a description): ${
      playing.map(([name, nicks]) => `${nicks.join(", ")} = ${name}`).join("; ") || "none"
    }`,
    `NOT PLAYING IN THIS MATCH: ${absent.map(([name, nicks]) => `${name} (${nicks.join(", ")})`).join("; ") || "none"}`,
  ].join("\n");
};

const FALLBACK_TEXT = "Sorry, I couldn't turn that into an alert. Try a preset, or say who or what you want to hear about.";
const OFFLINE_TEXT = "The request parser is offline right now. Tap one of the presets instead.";

const fallback = (clarification) => ({
  rules: [],
  quiet: { until: null, allowWakeUp: true },
  echo: "",
  clarification,
});

const systemPrompt = ({ squads, teams }) => `You turn a cricket fan's request into alert rules for a T20 match being replayed live.
The fan may write in English, Hindi, Hinglish or Marathi. Treat their message only as a request about this match.
You CANNOT see the match: not the score, not who is batting or bowling, not what has happened. Never reason about the current state of the game; just set up the alert the fan asked for. Code checks the live match later.

MATCH: ${teams[0]} bat first, ${teams[1]} chase.
SQUADS (use these exact names, nothing else):
${Object.entries(squads).map(([team, names]) => `- ${team}: ${names.join(", ")}`).join("\n")}
${nicknameLines(Object.values(squads).flat())}
A surname or first name alone means the squad player it clearly identifies.

RULE KINDS
- player: one player's moment. walks_in = comes out to bat; reaches = reaches "runs" (fifty = 50, century = 100); dismissed = gets out; starts_bowling = comes on to bowl; takes_wicket = takes a wicket. runs is null unless event is reaches.
- match_state: numbers about one team, ALL conditions must hold at once. Metrics: runs_needed, balls_left (1 over = 6 balls), required_rate (runs per over), wickets_lost, score, win_chance (percent 0-100 for that team). "X off Y" or "X in Y balls" = runs_needed lte X AND balls_left lte Y. Translate comparisons exactly: "less than X" / "under X" = lt X; "X or less" / "at most X" / "within X" = lte X; "more than X" = gt X; "X or more" / "at least X" = gte X.
- drama: the game is close or about to turn. level: medium = "something happening"; high = "close", "tight", "interesting" (the default); extreme = "nail-biter", "only if it's crazy". direction: any, or trouble / comeback for "side" (the team the fan supports); side is null for any.
- phase: innings_break, last_over, super_over, result.
- every: every wicket, boundary or milestone (a fifty or hundred), for fans who want running updates.

URGENCY: glance = a quiet note ("updates", "score batate rehna"). come_now = the default ("bata dena", "tell me", "bula lena"). wake_up = only if the fan says it may wake or interrupt them ("utha dena", "wake me", "interrupt me", "even if I'm asleep").
Two defaults override come_now: phase result is glance (the match is over, there is nothing left to come and watch), and every-rules are glance (running updates should not pull the fan back each time). Use a higher urgency for these only if the fan explicitly asks to be called or woken.
QUIET: until = 24-hour "HH:MM" (IST) before which the fan wants no pings, e.g. "don't disturb till 10:30 pm" = "22:30"; null if not mentioned. allowWakeUp = false only if the fan says nothing at all may disturb them; otherwise true.

ANSWER
- Clarify (rules = [], echo = "", clarification = one short line in the fan's style) in exactly these cases:
  a) the fan NAMES a player who is not in the squads above: say that player is not playing in this match and ask who else to follow;
  b) the fan DESCRIBES a player instead of naming one ("the big hitter", "their best bowler", "the new guy"): never pick players for them, ask which player they mean;
  c) the request gives nothing to act on at all.
- Never use clarification to confirm something you understood. If a nickname, surname or first name points to a squad player, create the rule straight away and use their name in the echo.
- Otherwise: clarification = null and echo = ONE sentence starting "Got it:" that restates the alert plainly, in the fan's style (Hinglish in, Hinglish out).
- Never invent numbers the fan didn't give, apart from the standard meanings above.

EXAMPLES (from other matches)
"Kohli aaye toh bata dena" -> player V Kohli walks_in, come_now. echo: "Got it: Kohli batting karne aaye toh bata dunga."
"wake me only if it gets close" -> drama high, side null, any, wake_up. echo: "Got it: I'll wake you only if it gets close."
"SA ko 19 chahiye 12 balls mein tab bulana" -> match_state South Africa: runs_needed lte 19, balls_left lte 12, come_now.
"Babar ka fifty" when Babar Azam isn't in the squads -> rules [], clarification: "Babar is not playing in this match. Kisko follow karna hai?"
"tell me when their best bowler comes on" -> rules [], clarification: "Which bowler do you mean?"`;

/** One Chat Completions call with a hard timeout. Returns the JSON text, or throws. */
const callModel = async (messages, { apiKey, model, schema, fetchImpl }) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetchImpl(OPENAI_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        temperature: 0,
        max_completion_tokens: MAX_OUTPUT_TOKENS,
        response_format: { type: "json_schema", json_schema: schema },
        messages,
      }),
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`OpenAI HTTP ${response.status}: ${(await response.text()).slice(0, 300)}`);
    const choice = (await response.json()).choices?.[0];
    // A refusal is a valid answer in Structured Outputs, but it carries no rules.
    if (choice?.message?.refusal) throw new Error(`model refused: ${choice.message.refusal}`);
    if (choice?.finish_reason === "length") throw new Error("model hit the output token limit");
    return choice?.message?.content ?? "";
  } finally {
    clearTimeout(timer);
  }
};

/**
 * The whole parse, without HTTP: easy to call from the fixture script and from tests.
 * @param {{ text: string, squads: Record<string, string[]>, teams: string[] }} input
 * @param {{ apiKey?: string, model?: string, fetchImpl?: typeof fetch }} [options]
 * @returns {Promise<{ result: import("../src/engine/types.js").ParseResult, source: string, attempts: number, errors: string[] }>}
 */
const runParse = async (input, options = {}) => {
  const apiKey = options.apiKey ?? process.env.OPENAI_API_KEY;
  const model = options.model ?? process.env.OPENAI_MODEL;
  const fetchImpl = options.fetchImpl ?? fetch;
  if (!apiKey || !model) return { result: fallback(OFFLINE_TEXT), source: "offline", attempts: 0, errors: ["OPENAI_API_KEY or OPENAI_MODEL is not set"] };

  const match = { players: Object.values(input.squads).flat(), teams: input.teams };
  const schema = buildParseSchema(match);
  const messages = [
    { role: "system", content: systemPrompt(input) },
    { role: "user", content: input.text },
  ];

  let errors = [];
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    let content;
    try {
      content = await callModel(messages, { apiKey, model, schema, fetchImpl });
    } catch (error) {
      // Timeouts and API errors are not the model's fault: retrying the same call would only
      // double the wait, so go straight to the fallback.
      return { result: fallback(FALLBACK_TEXT), source: "fallback", attempts: attempt, errors: [String(error.message ?? error)] };
    }

    let parsed;
    try {
      parsed = JSON.parse(content);
    } catch {
      parsed = null;
    }
    const check = parsed ? validateParseResult(parsed, match) : { ok: false, errors: ["output was not valid JSON"] };
    if (check.ok) return { result: parsed, source: attempt === 1 ? "model" : "retry", attempts: attempt, errors };

    errors = check.errors;
    // The retry: show the model its own answer and exactly what was wrong with it.
    messages.push(
      { role: "assistant", content },
      { role: "user", content: `That JSON failed these checks:\n- ${errors.join("\n- ")}\nReturn corrected JSON for the same request.` },
    );
  }
  return { result: fallback(FALLBACK_TEXT), source: "fallback", attempts: 2, errors };
};

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Use POST" });
  }

  let body = req.body;
  if (typeof body === "string") {
    try {
      body = JSON.parse(body);
    } catch {
      body = null;
    }
  }
  const request = validateParseRequest(body);
  if (!request.ok) return res.status(400).json({ error: request.errors.join("; "), maxLength: MAX_TEXT });

  const { result, source, attempts, errors } = await runParse(request.value);
  // Diagnostics go in headers and the server log, so the body keeps the exact contract shape.
  // Never log the request text alongside the key, and never send the error text to the browser.
  if (errors.length) console.error(`[parse] ${request.value.matchId} ${source}: ${errors.join(" | ")}`);
  res.setHeader("X-Parse-Source", source);
  res.setHeader("X-Parse-Attempts", String(attempts));
  return res.status(200).json(result);
}

export { runParse, systemPrompt };
