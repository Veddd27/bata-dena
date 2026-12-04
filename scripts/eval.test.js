import { readFile } from "node:fs/promises";
import { beforeAll, describe, expect, it } from "vitest";
import { findBall } from "../src/engine/replay.js";
import { legalPositions, scoreMoments } from "./eval.js";

// These moments are made up for testing the scoring rules only. Real labels live in labels/ and
// are written by a human; nothing here reads or writes them.
let match;
beforeAll(async () => {
  match = JSON.parse(await readFile(new URL("../public/data/matches/ind-pak-2022.json", import.meta.url), "utf8"));
});

/** A fake ping N legal balls before (+) or after (-) the ball at `at`. */
const pingRelativeTo = (innings, at, legalOffset) => {
  const legal = legalPositions(match);
  const target = legal[findBall(match, innings, at)] - legalOffset;
  // The LAST ball with that legal count, i.e. the delivery that completed it.
  const index = legal.lastIndexOf(target);
  return { ballIndex: index };
};

const MOMENT = { innings: 2, at: "18.6", what: "test moment" };

describe("scoreMoments", () => {
  it("counts a ping 1 to 12 legal balls before the moment as in time", () => {
    for (const lead of [1, 6, 12]) {
      const result = scoreMoments(match, [pingRelativeTo(2, "18.6", lead)], [MOMENT]);
      expect(result).toMatchObject({ inTime: 1, late: 0, missed: 0 });
      expect(result.moments[0].leadBalls).toBe(lead);
    }
  });

  it("counts a ping at the moment or up to 6 legal balls after it as late", () => {
    for (const lag of [0, -3, -6]) {
      expect(scoreMoments(match, [pingRelativeTo(2, "18.6", lag)], [MOMENT])).toMatchObject({ inTime: 0, late: 1, missed: 0 });
    }
  });

  it("counts too early (13+ before), too late (7+ after) or no ping as missed", () => {
    expect(scoreMoments(match, [pingRelativeTo(2, "18.6", 13)], [MOMENT]).missed).toBe(1);
    expect(scoreMoments(match, [pingRelativeTo(2, "18.6", -7)], [MOMENT]).missed).toBe(1);
    expect(scoreMoments(match, [], [MOMENT]).missed).toBe(1);
  });

  it("prefers in time over late when both happened", () => {
    const pings = [pingRelativeTo(2, "18.6", 4), pingRelativeTo(2, "18.6", -2)];
    expect(scoreMoments(match, pings, [MOMENT])).toMatchObject({ inTime: 1, late: 0 });
  });

  it("counts pings with no big moment near them", () => {
    const pings = [pingRelativeTo(2, "18.6", 3), { ballIndex: 0 }];
    expect(scoreMoments(match, pings, [MOMENT])).toMatchObject({ pings: 2, unrelated: 1 });
  });

  it("refuses a label that isn't a ball in the match", () => {
    expect(() => scoreMoments(match, [], [{ innings: 2, at: "25.1", what: "typo" }])).toThrow(/not a ball/);
  });
});
