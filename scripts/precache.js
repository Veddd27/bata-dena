// Save a narration for every ping the preset requests produce, so the demo works with no API.
//
//   node scripts/precache.js           fills in what's missing (pings that fell back to the template)
//   node scripts/precache.js --fresh   rewrites every narration
//
// For each match: replay each preset (plus the default "tell me when it matters") through the
// same triggers + policy as the UI, build the facts for every delivered ping, narrate it, and
// save it to public/data/cache/<matchId>.json under the key the UI looks up (facts.js cacheKey).
// Every narration is fact-checked again before it's written; the script fails if any doesn't pass.

import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { runNarrate } from "../api/narrate.js";
import { factCheck } from "../src/engine/factcheck.js";
import { buildFacts, cacheKey, withContext } from "../src/engine/facts.js";
import { DEFAULT_RULES, replayPings } from "../src/engine/policy.js";
import { TONES, validateNarration } from "../src/engine/validate.js";

const ROOT = new URL("../", import.meta.url);
const CACHE_DIR = new URL("public/data/cache/", ROOT);
const readJson = async (url) => JSON.parse(await readFile(url, "utf8"));
const fresh = process.argv.includes("--fresh");

const DEFAULT_REQUEST = { text: "tell me when it matters", rules: DEFAULT_RULES, quiet: { until: null, allowWakeUp: true }, echo: "" };

const main = async () => {
  if (existsSync(new URL(".env.local", ROOT))) process.loadEnvFile(new URL(".env.local", ROOT));
  if (!process.env.OPENAI_API_KEY || !process.env.OPENAI_MODEL) {
    console.error("Set OPENAI_API_KEY and OPENAI_MODEL in .env.local first.");
    process.exit(1);
  }

  const thresholds = await readJson(new URL("public/data/thresholds.json", ROOT));
  const presets = await readJson(new URL("public/data/presets.json", ROOT));
  const index = await readJson(new URL("public/data/matches/index.json", ROOT));
  await mkdir(CACHE_DIR, { recursive: true });

  const totals = { pings: 0, model: 0, retry: 0, template: 0, reused: 0, calls: 0, failedCheck: 0 };

  for (const { id } of index) {
    const match = await readJson(new URL(`public/data/matches/${id}.json`, ROOT));
    const file = new URL(`${id}.json`, CACHE_DIR);
    const old = !fresh && existsSync(file) ? await readJson(file) : {};
    const cache = {};

    // Both tones for every request: the UI has an English/Hinglish toggle, and a preset should
    // never fall back to the template just because the fan flipped it.
    for (const [request, tone] of [...(presets[id] ?? []), DEFAULT_REQUEST].flatMap((r) => TONES.map((t) => [r, t]))) {
      const { delivered } = replayPings(match, request.rules, { quiet: request.quiet, thresholds });
      console.log(`\n${id} · "${request.text}" (${tone}): ${delivered.length} ping(s)`);

      for (const ping of withContext(delivered, request.rules)) {
        const key = cacheKey({ rule: ping.rule, tone, lastSeen: ping.lastSeen, ballIndex: ping.ballIndex });
        const facts = buildFacts(match, ping.ballIndex, ping.lastSeen, ping);
        totals.pings += 1;
        if (cache[key]) continue; // two presets can share a ping

        let narration = old[key];
        let source = "reused";
        if (!narration) {
          const out = await runNarrate({ facts, tone });
          ({ result: narration, source } = out);
          totals.calls += out.attempts;
          out.errors.forEach((error) => console.log(`    note: ${error.slice(0, 160)}`));
        }
        totals[source] += 1;

        // The gate: nothing reaches the cache without passing the same checks the API uses.
        const problems = [...validateNarration(narration).errors, ...factCheck(narration, facts).bad.map((b) => `${b.field}: ${b.number} not in facts`)];
        if (problems.length) {
          totals.failedCheck += 1;
          console.log(`  FAIL ${facts.thisBall}: ${problems.join("; ")}`);
          continue;
        }
        console.log(`  ${facts.innings === 1 ? "1st" : "2nd"} ${facts.thisBall} [${source}] ${narration.title} | ${narration.body}`);
        // Templates aren't saved: the UI builds the identical one at runtime from the same
        // facts, and leaving the key empty means the next run tries the model again.
        if (source !== "template") cache[key] = narration;
      }
    }

    const sorted = Object.fromEntries(Object.entries(cache).sort(([a], [b]) => a.localeCompare(b)));
    await writeFile(file, `${JSON.stringify(sorted, null, 2)}\n`);
    console.log(`\nwrote public/data/cache/${id}.json (${Object.keys(sorted).length} narrations)`);
  }

  console.log(
    `\n${totals.pings} pings: ${totals.model} model, ${totals.retry} after a retry, ${totals.template} template, ${totals.reused} reused; ` +
      `${totals.calls} API calls; ${totals.failedCheck} failed the fact-check`,
  );
  process.exit(totals.failedCheck ? 1 : 0);
};

main();
