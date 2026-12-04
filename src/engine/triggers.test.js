import { readFile } from "node:fs/promises";
import { beforeAll, describe, expect, it } from "vitest";
import { BASELINE_RULES, baselinePings } from "./baseline.js";
import { BUDGET, COOLDOWN_LEGAL_BALLS, addMinutes, inQuietHours, replayPings } from "./policy.js";
import { evaluate, legalBallsAgo } from "./triggers.js";

const DATA = new URL("../../public/data/", import.meta.url);
const readJson = async (path) => JSON.parse(await readFile(new URL(path, DATA), "utf8"));
const MATCH_IDS = ["ind-pak-2022", "mi-csk-2019-final", "ind-sa-2024-final"];

const matches = {};
let thresholds;
beforeAll(async () => {
  thresholds = await readJson("thresholds.json");
  for (const id of MATCH_IDS) matches[id] = await readJson(`matches/${id}.json`);
});

/** Every raw trigger (no policy) for these rules over the whole match. */
const allTriggers = (match, rules) =>
  match.balls.flatMap((ball, i) => evaluate(rules, ball, match.balls[i - 1] ?? null, { match, thresholds }));

const at = (match, ping) => {
  const ball = match.balls[ping.ballIndex];
  return `${ball.innings}:${ball.over}.${ball.ballInOver}`;
};

describe("player rules", () => {
  it("Kohli walks_in fires exactly once in ind-pak-2022, on his first ball at the crease", () => {
    const match = matches["ind-pak-2022"];
    const rules = [{ kind: "player", player: "V Kohli", event: "walks_in", runs: null, urgency: "come_now" }];
    const pings = allTriggers(match, rules);
    expect(pings).toHaveLength(1);
    // Rahul is bowled on 1.5 of the chase; Kohli is at the crease from the next delivery.
    expect(at(match, pings[0])).toBe("2:1.6");
    expect(match.balls[pings[0].ballIndex - 1].wicket.playerOut).toBe("KL Rahul");
    expect(pings[0].reason).toEqual({ code: "walks_in", player: "V Kohli" });
    expect(replayPings(match, rules, { thresholds }).delivered).toHaveLength(1);
  });

  it("reaches fires on the crossing ball only, and an unbeaten batter is never dismissed", () => {
    const match = matches["ind-pak-2022"];
    const reaches = allTriggers(match, [{ kind: "player", player: "V Kohli", event: "reaches", runs: 50, urgency: "glance" }]);
    expect(reaches).toHaveLength(1);
    expect(reaches[0].reason.scored).toBeGreaterThanOrEqual(50);
    expect(allTriggers(match, [{ kind: "player", player: "V Kohli", event: "dismissed", runs: null, urgency: "glance" }])).toHaveLength(0);
  });

  it("starts_bowling fires once per innings the player bowls in", () => {
    const match = matches["mi-csk-2019-final"];
    const pings = allTriggers(match, [{ kind: "player", player: "JJ Bumrah", event: "starts_bowling", runs: null, urgency: "come_now" }]);
    expect(pings).toHaveLength(1);
    expect(match.balls[pings[0].ballIndex].bowler).toBe("JJ Bumrah");
  });
});

describe("match_state rules", () => {
  it("fires on the crossing, not on every ball after it", () => {
    const match = matches["ind-sa-2024-final"];
    const rule = {
      kind: "match_state",
      team: "South Africa",
      conditions: [
        { metric: "runs_needed", op: "lte", value: 30 },
        { metric: "balls_left", op: "lte", value: 30 },
      ],
      urgency: "come_now",
    };
    const pings = allTriggers(match, [rule]);
    expect(pings).toHaveLength(1);
    const ball = match.balls[pings[0].ballIndex];
    expect(ball.target - ball.score).toBeLessThanOrEqual(30);
    expect(120 - ball.legalBalls).toBeLessThanOrEqual(30);
  });

  it("a metric that doesn't apply to the team never matches", () => {
    // India bat first in this match, so they never have runs_needed.
    const match = matches["ind-sa-2024-final"];
    const rule = { kind: "match_state", team: "India", conditions: [{ metric: "runs_needed", op: "gte", value: 0 }], urgency: "glance" };
    expect(allTriggers(match, [rule])).toHaveLength(0);
  });
});

describe("drama rules", () => {
  it("only fires at or above the level's percentile, while swing is climbing", () => {
    for (const id of MATCH_IDS) {
      const match = matches[id];
      const pings = allTriggers(match, [{ kind: "drama", level: "high", side: null, direction: "any", urgency: "come_now" }]);
      expect(pings.length).toBeGreaterThan(0);
      pings.forEach((ping) => {
        const ball = match.balls[ping.ballIndex];
        expect(ball.swing).toBeGreaterThanOrEqual(thresholds.swing.p85);
        expect(ball.swing).toBeGreaterThan(legalBallsAgo(match, ball, 6).swing);
      });
    }
  });

  it("a stricter level never fires more often", () => {
    const match = matches["ind-pak-2022"];
    const count = (level) => allTriggers(match, [{ kind: "drama", level, side: null, direction: "any", urgency: "come_now" }]).length;
    expect(count("extreme")).toBeLessThanOrEqual(count("high"));
    expect(count("high")).toBeLessThanOrEqual(count("medium"));
  });

  it("trouble needs the side's win chance to have fallen 0.15+ over 12 legal balls", () => {
    const match = matches["ind-pak-2022"];
    const pings = allTriggers(match, [{ kind: "drama", level: "medium", side: "India", direction: "trouble", urgency: "come_now" }]);
    pings.forEach((ping) => expect(ping.reason.from - ping.reason.to).toBeGreaterThanOrEqual(0.15));
  });
});

describe("phase rules", () => {
  it("super_over fires zero times in all three matches", () => {
    for (const id of MATCH_IDS) {
      expect(allTriggers(matches[id], [{ kind: "phase", phase: "super_over", urgency: "wake_up" }])).toHaveLength(0);
    }
  });

  it("innings_break, last_over and result each fire once, at the right ball", () => {
    const match = matches["ind-pak-2022"];
    const phase = (name) => allTriggers(match, [{ kind: "phase", phase: name, urgency: "come_now" }]);

    const brk = phase("innings_break");
    expect(brk).toHaveLength(1);
    expect(match.balls[brk[0].ballIndex + 1].innings).toBe(2);

    const last = phase("last_over");
    expect(last).toHaveLength(1);
    expect(at(match, last[0])).toBe("2:19.1");

    const result = phase("result");
    expect(result).toHaveLength(1);
    expect(result[0].ballIndex).toBe(match.balls.length - 1);
    expect(result[0].reason.winner).toBe(match.result.winner);
  });
});

describe("every rules", () => {
  it("every wicket fires once per wicket ball; every boundary once per 4 or 6", () => {
    const match = matches["mi-csk-2019-final"];
    const wickets = match.balls.filter((ball) => ball.wicket).length;
    expect(allTriggers(match, [{ kind: "every", event: "wicket", urgency: "glance" }])).toHaveLength(wickets);
    const boundaries = match.balls.filter((ball) => ball.runs === 4 || ball.runs === 6).length;
    expect(allTriggers(match, [{ kind: "every", event: "boundary", urgency: "glance" }])).toHaveLength(boundaries);
  });

  it("every milestone catches Kohli's fifty in ind-pak-2022", () => {
    const pings = allTriggers(matches["ind-pak-2022"], [{ kind: "every", event: "milestone", urgency: "glance" }]);
    expect(pings.some((ping) => ping.reason.player === "V Kohli" && ping.reason.runs === 50)).toBe(true);
  });
});

describe("policy", () => {
  const kohli = (urgency) => [{ kind: "player", player: "V Kohli", event: "walks_in", runs: null, urgency }];

  it("quiet hours block a come_now ping but let a wake_up through", () => {
    const match = matches["ind-pak-2022"];
    const quiet = { until: "23:00", allowWakeUp: true };

    const blocked = replayPings(match, kohli("come_now"), { thresholds, quiet });
    expect(blocked.delivered).toHaveLength(0);
    expect(blocked.held.map((ping) => ping.why)).toEqual(["quiet_hours"]);

    expect(replayPings(match, kohli("wake_up"), { thresholds, quiet }).delivered).toHaveLength(1);
    // ...unless the fan said nothing at all may disturb them.
    expect(replayPings(match, kohli("wake_up"), { thresholds, quiet: { until: "23:00", allowWakeUp: false } }).delivered).toHaveLength(0);
  });

  it("quiet hours are measured from the match start, so they work past midnight", () => {
    expect(inQuietHours("23:50", "00:30", "20:00")).toBe(true);
    expect(inQuietHours("00:45", "00:30", "20:00")).toBe(false);
    expect(inQuietHours("21:00", null, "20:00")).toBe(false);
  });

  it("keeps a 12-legal-ball cooldown, except for wake_up", () => {
    const match = matches["mi-csk-2019-final"];
    const legalIndex = [];
    match.balls.reduce((count, ball) => {
      legalIndex.push(count + (ball.legal ? 1 : 0));
      return count + (ball.legal ? 1 : 0);
    }, 0);
    const gaps = (pings) => pings.slice(1).map((ping, k) => legalIndex[ping.ballIndex] - legalIndex[pings[k].ballIndex]);

    const glance = replayPings(match, [{ kind: "every", event: "boundary", urgency: "glance" }], { thresholds, budget: 99, cooldown: COOLDOWN_LEGAL_BALLS });
    expect(glance.held.some((ping) => ping.why === "cooldown")).toBe(true);
    gaps(glance.delivered).forEach((gap) => expect(gap).toBeGreaterThanOrEqual(COOLDOWN_LEGAL_BALLS));

    const wake = replayPings(match, [{ kind: "every", event: "boundary", urgency: "wake_up" }], { thresholds, budget: 99 });
    expect(wake.held.some((ping) => ping.why === "cooldown")).toBe(false);
  });

  it("a snooze holds everything but wake_up for 30 simulated minutes, then lets pings through", () => {
    const match = matches["mi-csk-2019-final"];
    const rules = [{ kind: "every", event: "wicket", urgency: "come_now" }];
    const all = replayPings(match, rules, { thresholds, budget: 99, cooldown: 0 }).delivered;
    const from = all[0].ballIndex;
    const until = addMinutes(match.balls[from].clock, 30);
    const snoozed = replayPings(match, rules, { thresholds, budget: 99, cooldown: 0, snoozes: [{ fromBall: from, until }] });
    // Nothing between the snooze and its end; everything after it still arrives.
    const start = match.balls[from].clock;
    snoozed.delivered.slice(1).forEach((ping) => expect(inQuietHours(match.balls[ping.ballIndex].clock, until, start)).toBe(false));
    expect(snoozed.held.some((ping) => ping.why === "snoozed")).toBe(true);
    expect(snoozed.delivered.length).toBeGreaterThan(1);
    const wake = replayPings(match, [{ ...rules[0], urgency: "wake_up" }], { thresholds, budget: 99, cooldown: 0, snoozes: [{ fromBall: from, until }] });
    expect(wake.held.some((ping) => ping.why === "snoozed")).toBe(false);
    expect(addMinutes("23:45", 30)).toBe("00:15");
  });

  it("uses the cooldown and escalate tuned in thresholds.json unless told otherwise", () => {
    const match = matches["ind-pak-2022"];
    const rules = [{ kind: "drama", level: "high", side: null, direction: "any", urgency: "come_now" }];
    const untuned = { ...thresholds, tuning: undefined };
    const swingAt = (ping) => match.balls[ping.ballIndex].swing;

    // Untuned: once told, a rising chase stays silent until swing falls back under the level.
    const before = replayPings(match, rules, { thresholds: untuned }).delivered;
    // Tuned: a ping again once swing has doubled since the last one (thresholds.tuning.escalate).
    const after = replayPings(match, rules, { thresholds }).delivered;
    expect(thresholds.tuning).toMatchObject({ tunedOn: "ind-pak-2022", escalate: 2 });
    const escalated = after.filter((ping, k) => k > 0 && swingAt(ping) >= swingAt(after[k - 1]) * thresholds.tuning.escalate);
    expect(escalated.length).toBeGreaterThan(0);
    expect(after.map((p) => p.ballIndex)).not.toEqual(before.map((p) => p.ballIndex));

    // An explicit option still wins over the tuned value.
    expect(replayPings(match, rules, { thresholds, escalate: null, cooldown: COOLDOWN_LEGAL_BALLS }).delivered).toEqual(before);
  });

  it("never sends more than the budget", () => {
    const match = matches["ind-sa-2024-final"];
    const { delivered, held } = replayPings(match, [{ kind: "every", event: "boundary", urgency: "wake_up" }], { thresholds });
    expect(delivered).toHaveLength(BUDGET);
    expect(held.some((ping) => ping.why === "budget")).toBe(true);
  });

  it("a player rule fires once even if it matches again", () => {
    const match = matches["ind-pak-2022"];
    // Two identical rules are still two rules, so each fires once: the key is per rule.
    const { delivered } = replayPings(match, [...kohli("wake_up"), ...kohli("wake_up")], { thresholds });
    expect(delivered).toHaveLength(2);
  });
});

describe("baseline", () => {
  it("is every wicket, every 50/100, the innings break and the result, with no policy", () => {
    for (const id of MATCH_IDS) {
      const match = matches[id];
      const pings = baselinePings(match);
      const codes = pings.map((ping) => ping.reason.code);
      expect(codes.filter((code) => code === "wicket")).toHaveLength(match.balls.filter((ball) => ball.wicket).length);
      expect(codes.filter((code) => code === "innings_break")).toHaveLength(1);
      expect(codes.filter((code) => code === "result")).toHaveLength(1);
      expect(pings.every((ping) => ping.ruleIndex < BASELINE_RULES.length)).toBe(true);
    }
  });
});
