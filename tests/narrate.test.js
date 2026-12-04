import { describe, expect, it } from "vitest";
import { runNarrate } from "../api/narrate.js";

const FACTS = {
  scoreLine: "IND 141/6 (17.2) need 19 off 16",
  score: "141/6",
  overs: "17.2",
  batting: "India",
  runsNeeded: 19,
  ballsLeft: 16,
  batters: [
    { name: "V Kohli", runs: 30, balls: 30 },
    { name: "HH Pandya", runs: 4, balls: 3 },
  ],
  bowler: { name: "Haris Rauf", overs: "3.2", runs: 28, wickets: 1 },
  winChanceNow: { India: 54, Pakistan: 46 },
  winChanceLastSeen: { India: 30, Pakistan: 70 },
  sinceLastSeen: { from: "2nd innings 14.2", runs: 41, wicketCount: 0, wickets: [], fours: 3, sixes: 2 },
  ping: { rule: { kind: "drama" }, urgency: "come_now", reason: { code: "drama", level: "high", expectedSwingPoints: 7 } },
};

const good = {
  title: "Game's turning at the MCG",
  body: "India 141/6, 19 off 16 needed. Your close-game alert just fired.",
  catchup: ["41 runs since 14.2", "3 fours and 2 sixes", "India 30% then, 54% now"],
  watchNext: "Kohli 30 off 30 with Pandya, Rauf bowling",
};

/** A fake fetch that answers with each of `replies` in turn and counts calls. */
const fakeOpenAI = (...replies) => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push(JSON.parse(init.body));
    const reply = replies[Math.min(calls.length - 1, replies.length - 1)];
    if (reply instanceof Error) throw reply;
    return { ok: true, json: async () => ({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify(reply) } }] }) };
  };
  return { fetchImpl, calls };
};

const options = (fetchImpl) => ({ apiKey: "test-key", model: "test-model", fetchImpl });

describe("runNarrate", () => {
  it("returns the model's narration when it passes both checks", async () => {
    const { fetchImpl, calls } = fakeOpenAI(good);
    const out = await runNarrate({ facts: FACTS, tone: "english" }, options(fetchImpl));
    expect(out).toMatchObject({ result: good, source: "model", attempts: 1 });
    expect(calls[0].response_format.json_schema.strict).toBe(true);
  });

  it("retries once, listing the invented number, and uses the corrected answer", async () => {
    const invented = { ...good, body: "India need 12 off 5 now" };
    const { fetchImpl, calls } = fakeOpenAI(invented, good);
    const out = await runNarrate({ facts: FACTS, tone: "english" }, options(fetchImpl));
    expect(out.source).toBe("retry");
    const feedback = calls[1].messages.at(-1).content;
    expect(feedback).toContain("body: 12 is not in the facts");
    expect(feedback).toContain("body: 5 is not in the facts");
  });

  it("retries on a too-long title too", async () => {
    const { fetchImpl, calls } = fakeOpenAI({ ...good, title: "x".repeat(41) }, good);
    expect((await runNarrate({ facts: FACTS, tone: "english" }, options(fetchImpl))).source).toBe("retry");
    expect(calls[1].messages.at(-1).content).toContain("title: 41 characters, max 40");
  });

  it("falls back to the template after two bad answers", async () => {
    const invented = { ...good, catchup: ["99 runs", "x", "y"] };
    const { fetchImpl, calls } = fakeOpenAI(invented, invented);
    const out = await runNarrate({ facts: FACTS, tone: "english" }, options(fetchImpl));
    expect(calls).toHaveLength(2);
    expect(out.source).toBe("template");
    expect(out.result.body).toContain("141/6");
  });

  it("falls back to the template at once on a timeout or API error, without retrying", async () => {
    const { fetchImpl, calls } = fakeOpenAI(new Error("The operation was aborted"));
    const out = await runNarrate({ facts: FACTS, tone: "hinglish" }, options(fetchImpl));
    expect(calls).toHaveLength(1);
    expect(out.source).toBe("template");
  });

  it("works with no key at all (template)", async () => {
    const out = await runNarrate({ facts: FACTS, tone: "english" }, { apiKey: "", model: "" });
    expect(out.source).toBe("offline");
    expect(out.result.catchup).toHaveLength(3);
  });
});
