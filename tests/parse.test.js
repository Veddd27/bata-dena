import { describe, expect, it, vi } from "vitest";
import { runParse } from "../api/parse.js";

// These tests fake the OpenAI HTTP call, so they check OUR logic (validate, retry, fallback)
// without a network or a key. The real model is exercised by scripts/parse-fixtures.js.

const input = {
  text: "Kohli aaye toh bata dena",
  teams: ["Pakistan", "India"],
  squads: { Pakistan: ["Babar Azam"], India: ["V Kohli", "HH Pandya"] },
};
const options = { apiKey: "test-key", model: "test-model" };

const good = {
  rules: [{ kind: "player", player: "V Kohli", event: "walks_in", runs: null, urgency: "come_now" }],
  quiet: { until: null, allowWakeUp: true },
  echo: "Got it: Kohli aaye toh bata dunga.",
  clarification: null,
};
const bad = { ...good, rules: [{ ...good.rules[0], runs: 50 }] }; // runs on walks_in: invalid

const reply = (content) => ({ ok: true, json: async () => ({ choices: [{ message: { content: JSON.stringify(content) }, finish_reason: "stop" }] }) });

describe("runParse", () => {
  it("returns the model's answer when it validates first time", async () => {
    const fetchImpl = vi.fn().mockResolvedValueOnce(reply(good));
    const outcome = await runParse(input, { ...options, fetchImpl });
    expect(outcome).toMatchObject({ result: good, source: "model", attempts: 1 });

    const body = JSON.parse(fetchImpl.mock.calls[0][1].body);
    expect(body).toMatchObject({ model: "test-model", temperature: 0, max_completion_tokens: 400 });
    expect(body.response_format.json_schema.strict).toBe(true);
  });

  it("treats a clarification that just confirms one squad player as a failure and retries", async () => {
    const confirming = { rules: [], quiet: good.quiet, echo: "", clarification: "V Kohli is in the match. Want an alert when V Kohli bats?" };
    const fetchImpl = vi.fn().mockResolvedValueOnce(reply(confirming)).mockResolvedValueOnce(reply(good));
    const outcome = await runParse(input, { ...options, fetchImpl });
    expect(outcome).toMatchObject({ result: good, source: "retry", attempts: 2 });
    expect(JSON.parse(fetchImpl.mock.calls[1][1].body).messages.at(-1).content).toContain("you already identified V Kohli");
  });

  it("leaves real clarifications alone: not playing, or two squad players named", async () => {
    for (const clarification of [
      "Bumrah is not playing in this match. Want V Kohli instead?",
      "Do you mean V Kohli or HH Pandya?",
      "Which player do you mean?",
    ]) {
      const fetchImpl = vi.fn().mockResolvedValueOnce(reply({ rules: [], quiet: good.quiet, echo: "", clarification }));
      expect((await runParse(input, { ...options, fetchImpl })).source).toBe("model");
    }
  });

  it("retries once with the validation errors, then succeeds", async () => {
    const fetchImpl = vi.fn().mockResolvedValueOnce(reply(bad)).mockResolvedValueOnce(reply(good));
    const outcome = await runParse(input, { ...options, fetchImpl });
    expect(outcome).toMatchObject({ result: good, source: "retry", attempts: 2 });

    const retryMessages = JSON.parse(fetchImpl.mock.calls[1][1].body).messages;
    expect(retryMessages.at(-2).role).toBe("assistant");
    expect(retryMessages.at(-1).content).toContain("runs: must be null");
  });

  it("falls back to a clarification after two bad answers", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(reply(bad));
    const outcome = await runParse(input, { ...options, fetchImpl });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(outcome.source).toBe("fallback");
    expect(outcome.result.rules).toEqual([]);
    expect(outcome.result.clarification).toMatch(/preset/);
  });

  it("doesn't retry an API error, it falls back at once", async () => {
    const fetchImpl = vi.fn().mockResolvedValue({ ok: false, status: 500, text: async () => "boom" });
    const outcome = await runParse(input, { ...options, fetchImpl });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(outcome.source).toBe("fallback");
  });

  it("works with no key at all: offline clarification", async () => {
    const outcome = await runParse(input, { apiKey: "", model: "" });
    expect(outcome.source).toBe("offline");
    expect(outcome.result.clarification).toMatch(/preset/);
  });
});
