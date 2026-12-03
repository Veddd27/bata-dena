import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { matchContext, validateParseResult } from "./validate.js";

// Presets are the demo's no-API path, so a typo in a stored rule must fail here, not on stage.
const load = async (path) => JSON.parse(await readFile(new URL(`../../public/data/${path}`, import.meta.url), "utf8"));

describe("presets.json", async () => {
  const presets = await load("presets.json");
  const index = await load("matches/index.json");

  it("has presets for every demo match", () => {
    expect(Object.keys(presets).sort()).toEqual(index.map((entry) => entry.id).sort());
  });

  for (const [matchId, list] of Object.entries(presets)) {
    it(`${matchId}: every preset is a valid parse result for that match`, async () => {
      const match = await load(`matches/${matchId}.json`);
      for (const preset of list) {
        const outcome = validateParseResult({ rules: preset.rules, quiet: preset.quiet, echo: preset.echo, clarification: null }, matchContext(match));
        expect(outcome.errors, preset.text).toEqual([]);
        expect(preset.text.length).toBeLessThanOrEqual(300);
      }
    });
  }
});
