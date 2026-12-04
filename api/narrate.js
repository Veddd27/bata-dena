// POST /api/narrate  { facts, tone }  ->  { title, body, catchup: [3], watchNext }
//
// Turns a ping's facts into a text from a friend. The model only writes words: WHEN to ping was
// already decided by plain code, and every number it writes must come from the facts.
//
// Flow: Structured Outputs -> length checks (validate.js) + fact-check (factcheck.js) -> on
// failure, one retry listing exactly what was wrong -> on a second failure, a template built
// from the facts. The fan always gets a correct notification; at worst it's a plainer one.

import { NARRATION_SCHEMA } from "../src/engine/schema.js";
import { describeBad, factCheck } from "../src/engine/factcheck.js";
import { templateNarration } from "../src/engine/facts.js";
import { NARRATION_LIMITS, validateNarrateRequest, validateNarration } from "../src/engine/validate.js";
import { callModel, readBody } from "./_lib/openai.js";

// The first precache run answered Hinglish requests in plain English, so the Hinglish line now
// says it applies to every field and shows what it sounds like.
const TONE_LINES = {
  english: "Write every field in casual English.",
  hinglish:
    'Write EVERY field (title, body, catchup, watchNext) in casual Hinglish: Hindi in Roman script mixed with English, the way friends text in India. For example: "Kohli aa gaye crease pe, abhi dekh lo" or "Bhai match palat raha hai, 19 chahiye 12 balls mein".',
};

const systemPrompt = (tone) => `You are a cricket-mad friend texting someone who isn't watching the match right now.
You get FACTS as JSON: the state of the match at this exact ball and what happened since they last looked. That is all you know.

RULES
- Use ONLY the facts given. Never add anything you know about these players, teams or this match from elsewhere, and never claim something the facts don't show (a hat-trick, "all out" unless 10 wickets are down, a record, who won).
- Every number you write must appear in the facts, in digits, exactly as given (scores like "141/6", overs like "17.2", percentages like 54%). Never calculate, round, add or subtract. If a number isn't in the facts, leave it out.
- Always say WHY you're pinging now: facts.ping says which of their alerts fired and why.
- Never predict what will happen and never say who will win. Mention a result only if facts.result exists.
- ${TONE_LINES[tone]} Use player surnames or the names as given.

WHAT TO WRITE
- title: max ${NARRATION_LIMITS.title} characters. The headline, like a notification title.
- body: max ${NARRATION_LIMITS.body} characters. The current score situation and why now.
- catchup: exactly 3 lines, max ${NARRATION_LIMITS.catchup} characters each: what they missed since facts.sinceLastSeen.from (runs, wickets, big or quiet overs, win chance then vs now).
- watchNext: max ${NARRATION_LIMITS.watchNext} characters. Who is at the crease or bowling and what the situation asks for, without predicting.`;

const describeProblems = (validation, check) => [...validation.errors, ...describeBad(check.bad)];

/**
 * The whole narration, without HTTP: easy to call from scripts/precache.js and from tests.
 * @param {{ facts: object, tone: "english" | "hinglish" }} input
 * @param {{ apiKey?: string, model?: string, fetchImpl?: typeof fetch }} [options]
 */
const runNarrate = async ({ facts, tone }, options = {}) => {
  const apiKey = options.apiKey ?? process.env.OPENAI_API_KEY;
  const model = options.model ?? process.env.OPENAI_MODEL;
  const fallback = (source, attempts, errors) => ({ result: templateNarration(facts, tone), source, attempts, errors });
  if (!apiKey || !model) return fallback("offline", 0, ["OPENAI_API_KEY or OPENAI_MODEL is not set"]);

  const messages = [
    { role: "system", content: systemPrompt(tone) },
    { role: "user", content: `FACTS:\n${JSON.stringify(facts)}` },
  ];

  let errors = [];
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    let content;
    try {
      content = await callModel(messages, { apiKey, model, schema: NARRATION_SCHEMA, fetchImpl: options.fetchImpl, temperature: 0.5 });
    } catch (error) {
      // Timeouts and API errors: retrying would only double the wait. Template now.
      return fallback("template", attempt, [String(error.message ?? error)]);
    }

    let parsed = null;
    try {
      parsed = JSON.parse(content);
    } catch {
      // handled below
    }
    const validation = parsed ? validateNarration(parsed) : { ok: false, errors: ["output was not valid JSON"] };
    const check = validation.ok ? factCheck(parsed, facts) : { ok: true, bad: [] };
    if (validation.ok && check.ok) return { result: parsed, source: attempt === 1 ? "model" : "retry", attempts: attempt, errors };

    errors = describeProblems(validation, check);
    messages.push(
      { role: "assistant", content },
      { role: "user", content: `That failed these checks:\n- ${errors.join("\n- ")}\nRewrite it. Use only numbers that appear in the facts.` },
    );
  }
  return fallback("template", 2, errors);
};

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Use POST" });
  }
  const request = validateNarrateRequest(readBody(req));
  if (!request.ok) return res.status(400).json({ error: request.errors.join("; ") });

  const { result, source, attempts, errors } = await runNarrate(request.value);
  if (errors.length) console.error(`[narrate] ${source}: ${errors.join(" | ")}`);
  res.setHeader("X-Narrate-Source", source);
  res.setHeader("X-Narrate-Attempts", String(attempts));
  return res.status(200).json(result);
}

export { runNarrate, systemPrompt };
