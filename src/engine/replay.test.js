import { readFile } from "node:fs/promises";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createReplay, eventsBetween, overNotation, scoreLine } from "./replay.js";

// Expected values below were checked by hand against the real India v Pakistan scorecard
// (T20 World Cup, MCG, 23 Oct 2022), not computed by the code under test.
let match;
beforeAll(async () => {
  match = JSON.parse(await readFile(new URL("../../public/data/matches/ind-pak-2022.json", import.meta.url), "utf8"));
});

const lastBall = () => match.balls.length - 1;

describe("overNotation", () => {
  it("counts only legal balls", () => {
    expect(overNotation(0)).toBe("0.0");
    expect(overNotation(12)).toBe("2.0");
    expect(overNotation(14)).toBe("2.2");
    expect(overNotation(119)).toBe("19.5");
    expect(overNotation(120)).toBe("20.0");
  });

  it("doesn't advance on a wide", () => {
    // Ball 13 is a wide at 2.1: the score shows 2.0 before and after it.
    const [before, wide] = [match.balls[12], match.balls[13]];
    expect(wide.extraType).toBe("wides");
    expect(wide.legalBalls).toBe(before.legalBalls);
    expect(overNotation(wide.legalBalls)).toBe("2.0");
  });
});

describe("scoreLine", () => {
  it("shows the first innings without a chase", () => {
    expect(scoreLine(match.balls[125], match)).toBe("PAK 159/8 (20.0)");
  });

  it("shows what the chase needs", () => {
    expect(scoreLine(match.balls[241], match)).toBe("IND 144/4 (19.0) need 16 off 6");
    expect(scoreLine(match.balls[242], match)).toBe("IND 144/5 (19.1) need 16 off 5");
  });

  it("drops 'need' once the target is reached", () => {
    expect(scoreLine(match.balls[lastBall()], match)).toBe("IND 160/6 (20.0)");
  });
});

describe("eventsBetween", () => {
  it("Rauf's 19th over: 15 runs, Kohli's two sixes, no wicket", () => {
    const events = eventsBetween(match, 235, 241); // after 18.0 (129/4) to 19.0 (144/4)
    expect(events.runs).toBe(15);
    expect(events.wickets).toEqual([]);
    expect(events.sixes).toBe(2);
    expect(events.fours).toBe(0);
    expect(events.boundaries.map((b) => [b.batter, b.at])).toEqual([["V Kohli", "18.5"], ["V Kohli", "18.6"]]);
    expect(events.wpFirstChange).toBeCloseTo(0.5462 - 0.7335, 4);
  });

  it("the last over: 16 runs, Pandya and Karthik out, the no-ball six", () => {
    const events = eventsBetween(match, 241, lastBall());
    expect(events.runs).toBe(16);
    expect(events.wickets.map((w) => [w.playerOut, w.kind, w.fielders, w.bowler, w.at])).toEqual([
      ["HH Pandya", "caught", ["Babar Azam"], "Mohammad Nawaz", "19.1"],
      ["KD Karthik", "stumped", ["Mohammad Rizwan"], "Mohammad Nawaz", "19.5"],
    ]);
    expect(events.sixes).toBe(1);
    expect(events.boundaries[0]).toMatchObject({ batter: "V Kohli", at: "19.4" });
  });

  it("India's collapse to 31/4", () => {
    const events = eventsBetween(match, 125, 162); // innings break to Axar's run out
    expect(events.wickets.map((w) => w.playerOut)).toEqual(["KL Rahul", "RG Sharma", "SA Yadav", "AR Patel"]);
    expect(events.runs).toBe(31);
  });

  it("the whole match from before the first ball", () => {
    const events = eventsBetween(match, -1, lastBall());
    expect(events.runs).toBe(159 + 160);
    expect(events.wickets).toHaveLength(8 + 6);
  });

  it("an empty range has no events", () => {
    expect(eventsBetween(match, 50, 50)).toMatchObject({ runs: 0, wickets: [], fours: 0, sixes: 0, wpFirstChange: 0 });
  });

  it("rejects bad ranges", () => {
    expect(() => eventsBetween(match, 10, 5)).toThrow(RangeError);
    expect(() => eventsBetween(match, -2, 5)).toThrow(RangeError);
    expect(() => eventsBetween(match, 0, match.balls.length)).toThrow(RangeError);
  });
});

describe("createReplay", () => {
  afterEach(() => vi.useRealTimers());

  it("plays to the end at the fastest speed and stops", () => {
    vi.useFakeTimers();
    const replay = createReplay(match);
    replay.setSpeed(1);
    replay.play();
    // 1 second per over = one ball every 1000/6 ms.
    vi.advanceTimersByTime((match.balls.length + 5) * (1000 / 6));
    expect(replay.getState()).toMatchObject({ index: lastBall(), playing: false, atEnd: true });
    replay.destroy();
  });

  it("seeks backwards and keeps state immutable", () => {
    const replay = createReplay(match);
    replay.seek(200);
    const at200 = replay.getState();
    replay.seek(30);
    expect(replay.getState().ball.i).toBe(30);
    expect(at200.index).toBe(200); // the old snapshot did not change under us
    replay.seek(-99);
    expect(replay.getState()).toMatchObject({ index: -1, ball: null });
  });

  it("only accepts 1, 2 or 4 seconds per over", () => {
    const replay = createReplay(match);
    expect(() => replay.setSpeed(3)).toThrow(RangeError);
  });
});
