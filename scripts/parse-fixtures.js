// Run the parse fixtures against the real model and print request, rules and echo.
//
//   node scripts/parse-fixtures.js                          calls api/parse.js directly (.env.local loaded)
//   node scripts/parse-fixtures.js --url http://localhost:3000   goes through `vercel dev` instead
//
// Fixtures live in scripts/parse-fixtures.json:
//   { "match": "ind-pak-2022", "text": "...", "expect": "clarification" }
//   { "match": "...", "text": "...", "expect": { "rules": [ { "kind": "player", "player": "V Kohli", "event": "walks_in" } ], "quiet": { "until": "22:30" } } }
// Each expected rule lists only the fields that matter; it passes if some returned rule has
// those exact values, and the number of rules matches.

import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { runParse } from "../api/parse.js";
import { matchContext } from "../src/engine/validate.js";

const ROOT = new URL("../", import.meta.url);
const FIXTURES = new URL("scripts/parse-fixtures.json", ROOT);

const readJson = async (url) => JSON.parse(await readFile(url, "utf8"));

const urlArg = process.argv.indexOf("--url");
const baseUrl = urlArg > -1 ? process.argv[urlArg + 1] : null;

const parseOne = async (fixture, match) => {
  const context = matchContext(match);
  const input = { text: fixture.text, matchId: match.id, squads: match.squads, teams: context.teams };
  if (!baseUrl) return runParse(input);

  const response = await fetch(`${baseUrl}/api/parse`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  return {
    result: await response.json(),
    source: response.headers.get("x-parse-source") ?? `HTTP ${response.status}`,
    attempts: Number(response.headers.get("x-parse-attempts") ?? 0),
    errors: [],
  };
};

// Runs, balls, wickets and score are whole numbers, so "less than 20" and "at most 19" are the
// same rule. Normalise to lte/gte before comparing, and ignore the order of conditions.
const WHOLE_NUMBER_METRICS = ["runs_needed", "balls_left", "wickets_lost", "score"];
const normaliseConditions = (conditions) =>
  (conditions ?? [])
    .map(({ metric, op, value }) => {
      if (WHOLE_NUMBER_METRICS.includes(metric) && op === "lt") return { metric, op: "lte", value: value - 1 };
      if (WHOLE_NUMBER_METRICS.includes(metric) && op === "gt") return { metric, op: "gte", value: value + 1 };
      return { metric, op, value };
    })
    .map((condition) => JSON.stringify(condition))
    .sort();

const subsetMatches = (expected, actual) =>
  Object.entries(expected).every(([key, value]) =>
    key === "conditions"
      ? JSON.stringify(normaliseConditions(actual?.conditions)) === JSON.stringify(normaliseConditions(value))
      : JSON.stringify(actual?.[key]) === JSON.stringify(value),
  );

const check = (expect, result) => {
  if (expect === "clarification") {
    return result.rules.length === 0 && Boolean(result.clarification) ? [] : ["expected a clarification and no rules"];
  }
  const problems = [];
  if (result.clarification) problems.push(`asked instead: "${result.clarification}"`);
  if (expect.rules) {
    if (result.rules.length !== expect.rules.length) problems.push(`expected ${expect.rules.length} rule(s), got ${result.rules.length}`);
    expect.rules.forEach((wanted) => {
      if (!result.rules.some((rule) => subsetMatches(wanted, rule))) problems.push(`no rule matching ${JSON.stringify(wanted)}`);
    });
  }
  if (expect.quiet && !subsetMatches(expect.quiet, result.quiet)) problems.push(`quiet ${JSON.stringify(result.quiet)} != ${JSON.stringify(expect.quiet)}`);
  return problems;
};

const main = async () => {
  if (existsSync(new URL(".env.local", ROOT)) && !baseUrl) process.loadEnvFile(new URL(".env.local", ROOT));
  if (!existsSync(FIXTURES)) {
    console.error("No scripts/parse-fixtures.json yet: paste the 12 fixtures from the plan doc first.");
    process.exit(1);
  }
  if (!baseUrl && (!process.env.OPENAI_API_KEY || !process.env.OPENAI_MODEL)) {
    console.error("Set OPENAI_API_KEY and OPENAI_MODEL in .env.local (or pass --url to use vercel dev).");
    process.exit(1);
  }

  const fixtures = await readJson(FIXTURES);
  const allMatchIds = (await readJson(new URL("public/data/matches/index.json", ROOT))).map((entry) => entry.id);
  const matches = {};
  let passed = 0;
  let calls = 0;

  for (const [n, fixture] of fixtures.entries()) {
    // "any" means the request should behave the same in every demo match, so run it in each.
    const matchIds = fixture.match === "any" ? allMatchIds : [fixture.match];
    let fixtureOk = true;

    for (const matchId of matchIds) {
      matches[matchId] ??= await readJson(new URL(`public/data/matches/${matchId}.json`, ROOT));
      const started = performance.now();
      const { result, source, attempts, errors } = await parseOne(fixture, matches[matchId]);
      const ms = Math.round(performance.now() - started);
      calls += attempts;
      const problems = check(fixture.expect, result);
      if (problems.length) fixtureOk = false;

      console.log(`\n#${n + 1} [${problems.length ? "FAIL" : "PASS"}] ${matchId}  (${source}, ${attempts} call${attempts === 1 ? "" : "s"}, ${ms} ms)`);
      console.log(`  request: ${fixture.text}`);
      result.rules.forEach((rule) => console.log(`  rule:    ${JSON.stringify(rule)}`));
      if (result.quiet.until) console.log(`  quiet:   ${JSON.stringify(result.quiet)}`);
      console.log(result.clarification ? `  asks:    ${result.clarification}` : `  echo:    ${result.echo}`);
      errors.forEach((error) => console.log(`  note:    ${error.slice(0, 200)}`));
      problems.forEach((problem) => console.log(`  problem: ${problem}`));
    }
    if (fixtureOk) passed += 1;
  }

  console.log(`\n${passed}/${fixtures.length} fixtures behaved as expected (${calls} model calls)`);
  process.exit(passed === fixtures.length ? 0 : 1);
};

main();
