import { describe, expect, it } from "vitest";
import { buildParseSchema } from "./schema.js";
import { isClockTime, validateParseRequest, validateParseResult } from "./validate.js";

const match = {
  players: ["V Kohli", "RG Sharma", "HH Pandya", "Babar Azam", "Shaheen Shah Afridi"],
  teams: ["Pakistan", "India"],
};

const result = (overrides = {}) => ({
  rules: [{ kind: "player", player: "V Kohli", event: "walks_in", runs: null, urgency: "come_now" }],
  quiet: { until: null, allowWakeUp: true },
  echo: "Got it: I'll ping you when Kohli walks in.",
  clarification: null,
  ...overrides,
});

describe("buildParseSchema", () => {
  // OpenAI rejects a strict schema if any object forgets a key in `required` or allows extras.
  const strictProblems = (schema, path = "$") => {
    const problems = [];
    if (schema.type === "object") {
      const keys = Object.keys(schema.properties);
      if (schema.additionalProperties !== false) problems.push(`${path}: additionalProperties`);
      if (JSON.stringify([...schema.required].sort()) !== JSON.stringify([...keys].sort())) problems.push(`${path}: required`);
      keys.forEach((key) => problems.push(...strictProblems(schema.properties[key], `${path}.${key}`)));
    }
    if (schema.items) problems.push(...strictProblems(schema.items, `${path}[]`));
    (schema.anyOf ?? []).forEach((branch, b) => problems.push(...strictProblems(branch, `${path}|${b}`)));
    return problems;
  };

  it("is valid for strict mode: every object closed, every key required", () => {
    const { schema, strict } = buildParseSchema(match);
    expect(strict).toBe(true);
    expect(strictProblems(schema)).toEqual([]);
  });

  it("limits player and team names to this match", () => {
    const text = JSON.stringify(buildParseSchema(match));
    expect(text).toContain('"V Kohli"');
    expect(text).not.toContain("MS Dhoni");
  });
});

describe("validateParseResult", () => {
  it("accepts one rule of every kind", () => {
    const rules = [
      { kind: "player", player: "V Kohli", event: "reaches", runs: 50, urgency: "glance" },
      {
        kind: "match_state",
        team: "India",
        conditions: [
          { metric: "runs_needed", op: "lte", value: 19 },
          { metric: "balls_left", op: "lte", value: 12 },
        ],
        urgency: "come_now",
      },
      { kind: "drama", level: "high", side: "India", direction: "trouble", urgency: "come_now" },
      { kind: "phase", phase: "last_over", urgency: "wake_up" },
      { kind: "every", event: "wicket", urgency: "glance" },
    ];
    expect(validateParseResult(result({ rules, quiet: { until: "22:30", allowWakeUp: true } }), match)).toEqual({ ok: true, errors: [] });
  });

  it("accepts a clarification with no rules", () => {
    const outcome = validateParseResult(result({ rules: [], echo: "", clarification: "Which player do you mean?" }), match);
    expect(outcome.ok).toBe(true);
  });

  it.each([
    ["a player not in the squads", { rules: [{ kind: "player", player: "MS Dhoni", event: "walks_in", runs: null, urgency: "come_now" }] }, "not in either squad"],
    ["runs on a non-reaches event", { rules: [{ kind: "player", player: "V Kohli", event: "walks_in", runs: 50, urgency: "come_now" }] }, "must be null"],
    ["reaches without runs", { rules: [{ kind: "player", player: "V Kohli", event: "reaches", runs: null, urgency: "come_now" }] }, "whole number"],
    ["an impossible number", { rules: [{ kind: "match_state", team: "India", conditions: [{ metric: "balls_left", op: "lte", value: 300 }], urgency: "come_now" }] }, "from 0 to 120"],
    ["a team that isn't playing", { rules: [{ kind: "match_state", team: "Australia", conditions: [{ metric: "score", op: "gte", value: 100 }], urgency: "glance" }] }, "not playing"],
    ["a bad time", { quiet: { until: "10:30pm", allowWakeUp: true } }, "24-hour time"],
    ["rules plus a clarification", { clarification: "Did you mean Kohli?" }, "must be null when there are rules"],
    ["an echo without Got it:", { echo: "Okay, Kohli." }, 'start with "Got it:"'],
    ["comeback with no side", { rules: [{ kind: "drama", level: "high", side: null, direction: "comeback", urgency: "come_now" }] }, "needs a team"],
    ["an extra key", { rules: [{ kind: "phase", phase: "result", urgency: "glance", note: "hi" }] }, "unexpected note"],
  ])("rejects %s", (_, overrides, message) => {
    const outcome = validateParseResult(result(overrides), match);
    expect(outcome.ok).toBe(false);
    expect(outcome.errors.join(" | ")).toContain(message);
  });
});

describe("isClockTime", () => {
  it("accepts 24-hour HH:MM only", () => {
    expect(["00:00", "09:05", "22:30", "23:59"].every(isClockTime)).toBe(true);
    expect(["24:00", "9:05", "22:60", "10:30pm", null].some(isClockTime)).toBe(false);
  });
});

describe("validateParseRequest", () => {
  const body = { text: "Kohli aaye toh bata dena", matchId: "ind-pak-2022", teams: ["Pakistan", "India"], squads: { Pakistan: ["Babar Azam"], India: ["V Kohli"] } };

  it("accepts a normal request and trims the text", () => {
    const outcome = validateParseRequest({ ...body, text: "  hi  " });
    expect(outcome.ok).toBe(true);
    expect(outcome.value.text).toBe("hi");
  });

  it("rejects text over 300 characters", () => {
    expect(validateParseRequest({ ...body, text: "a".repeat(301) }).ok).toBe(false);
  });

  it("rejects missing squads", () => {
    expect(validateParseRequest({ ...body, squads: null }).errors.join()).toContain("squads");
  });
});
