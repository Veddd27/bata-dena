import { readFile } from "node:fs/promises";
import { beforeAll, describe, expect, it } from "vitest";
import { allowedNumbers, factCheck, numbersIn } from "./factcheck.js";
import { buildFacts, templateNarration, toneFor } from "./facts.js";
import { DEFAULT_RULES, replayPings } from "./policy.js";
import { validateNarration } from "./validate.js";

const DATA = new URL("../../public/data/", import.meta.url);
const readJson = async (path) => JSON.parse(await readFile(new URL(path, DATA), "utf8"));
const MATCH_IDS = ["ind-pak-2022", "mi-csk-2019-final", "ind-sa-2024-final"];

const matches = {};
let thresholds;
let presets;
beforeAll(async () => {
  thresholds = await readJson("thresholds.json");
  presets = await readJson("presets.json");
  for (const id of MATCH_IDS) matches[id] = await readJson(`matches/${id}.json`);
});

// A small hand-written facts object, so the fact-check tests don't depend on match data.
const FACTS = {
  scoreLine: "IND 141/6 (17.2) need 19 off 16",
  score: "141/6",
  overs: "17.2",
  runsNeeded: 19,
  ballsLeft: 16,
  winChanceNow: { India: 54, Pakistan: 46 },
  batters: [{ name: "V Kohli", runs: 30, balls: 30 }],
  sinceLastSeen: { from: "2nd innings 14.2", runs: 41 },
};

const narration = (overrides = {}) => ({
  title: "Kohli on 30",
  body: "India 141/6 after 17.2, 19 off 16 needed",
  catchup: ["41 runs since 14.2", "Kohli 30 off 30", "India win chance 54%"],
  watchNext: "Kohli and the last 16 balls",
  ...overrides,
});

describe("numbersIn", () => {
  it("reads scores, overs, 'X off Y' and percentages as plain numbers", () => {
    expect(numbersIn("141/6 after 17.2, 30 off 30, 54%")).toEqual(["141", "6", "17.2", "30", "30", "54"]);
    expect(numbersIn("no numbers here")).toEqual([]);
    expect(numbersIn("20.0 overs")).toEqual(["20"]);
  });
});

describe("factCheck", () => {
  it("passes when every number is in the facts, including derived forms", () => {
    expect(factCheck(narration(), FACTS)).toEqual({ ok: true, bad: [] });
  });

  it("collects numbers from nested values and from inside strings", () => {
    const allowed = allowedNumbers(FACTS);
    ["141", "6", "17.2", "19", "16", "54", "46", "30", "14.2", "41", "2"].forEach((n) => expect(allowed.has(n)).toBe(true));
  });

  it("fails on an invented number and says where it was", () => {
    const result = factCheck(narration({ body: "India need 12 off 6" }), FACTS);
    expect(result.ok).toBe(false);
    expect(result.bad).toEqual([{ field: "body", number: "12" }]);
  });

  it("fails on a computed number the facts don't contain", () => {
    // 19 needed off 16 is a required rate of 7.125; the model must not work that out itself.
    const result = factCheck(narration({ catchup: ["Need 7.1 an over", "Kohli 30 off 30", "54%"] }), FACTS);
    expect(result.bad).toEqual([{ field: "catchup[0]", number: "7.1" }]);
  });

  it("fails on claims without a number that the facts don't back", () => {
    const result = factCheck(narration({ title: "Pandya ka hat-trick!", body: "India 141/6 all out" }), FACTS);
    expect(result.bad).toEqual([
      { field: "title", claim: "hat-trick" },
      { field: "body", claim: "all out" },
    ]);
    // "won" needs facts.result; with one, it's fine.
    expect(factCheck(narration({ title: "India won" }), FACTS).ok).toBe(false);
    expect(factCheck(narration({ title: "India won" }), { ...FACTS, result: { winner: "India" } }).ok).toBe(true);
  });

  it("fails on a rounded percentage and a wrong over", () => {
    const result = factCheck(narration({ title: "55% now", watchNext: "From 17.3 on" }), FACTS);
    expect(result.bad.map((b) => b.number)).toEqual(["55", "17.3"]);
  });
});

describe("buildFacts", () => {
  const firstPing = (match, rules) => {
    const ping = replayPings(match, rules, { thresholds }).delivered[0];
    return { ...ping, rule: rules[ping.ruleIndex] };
  };

  it("never contains anything from after the ping's ball", () => {
    const match = matches["ind-pak-2022"];
    const rules = [{ kind: "player", player: "V Kohli", event: "walks_in", runs: null, urgency: "come_now" }];
    const ping = firstPing(match, rules);
    const facts = buildFacts(match, ping.ballIndex, -1, ping);
    const text = JSON.stringify(facts);
    expect(facts.result).toBeUndefined();
    expect(text).not.toContain(match.result.margin);
    // Kohli has 0 runs here; his final 82 must not be anywhere.
    expect(facts.batters.find((b) => b.name === "V Kohli").runs).toBeLessThan(5);
    expect(text).not.toContain("82");
  });

  it("carries only whole percentages and fan-readable numbers", () => {
    const match = matches["mi-csk-2019-final"];
    const ping = firstPing(match, DEFAULT_RULES);
    const facts = buildFacts(match, ping.ballIndex, -1, ping);
    Object.values(facts.winChanceNow).forEach((p) => expect(Number.isInteger(p)).toBe(true));
    expect(facts.ping.reason.swing).toBeUndefined();
    expect(Number.isInteger(facts.ping.reason.expectedSwingPoints)).toBe(true);
  });

  it("rejects a lastSeen that isn't before the ball", () => {
    const match = matches["ind-pak-2022"];
    const ping = firstPing(match, DEFAULT_RULES);
    expect(() => buildFacts(match, ping.ballIndex, ping.ballIndex, ping)).toThrow(RangeError);
  });
});

describe("templateNarration", () => {
  it("passes validation and the fact-check for every preset ping in every match, in both tones", () => {
    let checked = 0;
    for (const id of MATCH_IDS) {
      const match = matches[id];
      const requests = [...presets[id], { rules: DEFAULT_RULES, quiet: { until: null, allowWakeUp: true } }];
      for (const request of requests) {
        const { delivered } = replayPings(match, request.rules, { quiet: request.quiet, thresholds });
        delivered.forEach((ping, k) => {
          const lastSeen = k === 0 ? -1 : delivered[k - 1].ballIndex;
          const facts = buildFacts(match, ping.ballIndex, lastSeen, { ...ping, rule: request.rules[ping.ruleIndex] });
          for (const tone of ["english", "hinglish"]) {
            const text = templateNarration(facts, tone);
            expect(validateNarration(text).errors).toEqual([]);
            expect(factCheck(text, facts).bad).toEqual([]);
            checked += 1;
          }
        });
      }
    }
    expect(checked).toBeGreaterThan(20);
  });
});

describe("templateNarration on a wicket ball", () => {
  it("doesn't name the batter who just got out as still batting", () => {
    const match = matches["ind-pak-2022"];
    const rules = [{ kind: "phase", phase: "last_over", urgency: "come_now" }];
    const ping = replayPings(match, rules, { thresholds }).delivered[0];
    const facts = buildFacts(match, ping.ballIndex, -1, { ...ping, rule: rules[0] });
    expect(facts.batters.find((b) => b.out)?.name).toBe("HH Pandya");
    const text = templateNarration(facts, "english");
    expect(text.watchNext).not.toContain("Pandya");
    expect(text.watchNext).toContain("new batter");
  });
});

describe("toneFor", () => {
  it("reads Hinglish from the fan's words", () => {
    expect(toneFor("Got it: Kohli batting karne aaye toh bata dunga.")).toBe("hinglish");
    expect(toneFor("Got it: I'll wake you only if it gets close.")).toBe("english");
    expect(toneFor("")).toBe("english");
  });
});
