// Every number in generated text must appear in the facts. This is the check that makes the
// narrator safe to put in front of a fan: a model that invents "needs 12 off 6" when it's really
// 19 off 12 is worse than no notification at all.
//
// How it reads numbers: every run of digits, with an optional decimal part, is one number. So
// "141/6" is 141 and 6, "30 off 30" is 30 and 30, "17.2" stays 17.2 (an over), "54%" is 54.
// Each must appear somewhere in the facts, which carry the same forms ("141/6", "17.2", 54).
//
// What it can't catch: a real number used in the wrong place (a batter's 17 balls reused as
// "17 needed"). Set membership checks that a number exists, not what it means. Spelled-out
// numbers ("two wickets") aren't checked either; the prompt asks for digits.

const NUMBER = /\d+(?:\.\d+)?/g;

/** "20.0" and "20" are the same number; "17.2" (an over) is kept as written. */
const normalise = (token) => String(Number(token));

/** Every number in a piece of text, normalised. */
const numbersIn = (text) => (String(text).match(NUMBER) ?? []).map(normalise);

/** Every number anywhere in the facts: in values, in strings ("IND 141/6 (17.2)"), at any depth. */
const allowedNumbers = (facts) => {
  const allowed = new Set();
  const walk = (value) => {
    if (value === null || value === undefined) return;
    if (typeof value === "number") allowed.add(normalise(value));
    else if (typeof value === "string") numbersIn(value).forEach((n) => allowed.add(n));
    else if (Array.isArray(value)) value.forEach(walk);
    else if (typeof value === "object") Object.values(value).forEach(walk);
  };
  walk(facts);
  return allowed;
};

/** All the text a narration shows, field by field, so a failure can say where it was. */
const narrationTexts = (narration) => [
  ["title", narration.title],
  ["body", narration.body],
  ...(narration.catchup ?? []).map((line, i) => [`catchup[${i}]`, line]),
  ["watchNext", narration.watchNext],
];

// A few cricket claims that carry no number but are still checkable, each with the fact that
// must back it. Added after the first precache run: the model wrote "Pandya ka hat-trick!" (it
// wasn't one) and "169/8 all out" (8 wickets isn't all out). Both passed the number check.
// This is a short list of real failures, not a general claim checker.
const wicketsIn = (facts) => Number(String(facts.score ?? "").split("/")[1]);
const CLAIMS = [
  { name: "all out", pattern: /\ball[ -]?out\b/i, backed: (facts) => wicketsIn(facts) === 10 },
  { name: "hat-trick", pattern: /\bhat[ -]?trick\b/i, backed: () => false }, // facts never carry one
  { name: "a result", pattern: /\b(won|clinch(?:es|ed)?|victory|jeet (?:gaye|gaya|gayi|liya))\b/i, backed: (facts) => Boolean(facts.result) },
];

/**
 * @param {{ title: string, body: string, catchup: string[], watchNext: string }} narration
 * @param {object} facts output of buildFacts
 * @returns {{ ok: boolean, bad: { field: string, number?: string, claim?: string }[] }}
 */
const factCheck = (narration, facts) => {
  const allowed = allowedNumbers(facts);
  const bad = narrationTexts(narration).flatMap(([field, text]) => [
    ...numbersIn(text ?? "")
      .filter((number) => !allowed.has(number))
      .map((number) => ({ field, number })),
    ...CLAIMS.filter(({ pattern, backed }) => pattern.test(text ?? "") && !backed(facts)).map(({ name }) => ({ field, claim: name })),
  ]);
  return { ok: bad.length === 0, bad };
};

/** One line per problem, for the retry message and logs. */
const describeBad = (bad) => bad.map(({ field, number, claim }) => (number ? `${field}: ${number} is not in the facts` : `${field}: says "${claim}", which the facts don't support`));

export { allowedNumbers, describeBad, factCheck, numbersIn };
