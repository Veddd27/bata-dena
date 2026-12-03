// Decides WHICH rules match a ball. Plain code, no AI: given the same ball, it always gives the
// same answer, and the answer can be tested against the real match files.
//
// evaluate() only looks at the current ball and balls BEFORE it (for "6 balls ago" lookbacks).
// It never reads a later ball, so a ping can never leak what happens next.
//
// It does not decide whether a matching rule is worth interrupting the fan for: cooldowns,
// quiet hours and the budget are policy.js's job. Keeping the two apart means each can be
// tested on its own.

import { BALLS_PER_INNINGS } from "./replay.js";

/** @typedef {import("./types.js").Match} Match */
/** @typedef {import("./types.js").Ball} Ball */
/** @typedef {import("./types.js").Rule} Rule */

const DRAMA_PERCENTILE = { medium: "p70", high: "p85", extreme: "p95" };
const DRAMA_LOOKBACK = 6; // legal balls: swing must be climbing, not just high
const DIRECTION_LOOKBACK = 12; // legal balls
const DIRECTION_MOVE = 0.15; // win chance moved this much over the lookback
const COMEBACK_FROM = 0.3; // a comeback starts from a losing position
const MILESTONES = [50, 100];

// Dismissals the bowler doesn't get credit for.
const NOT_BOWLERS_WICKET = ["run out", "retired hurt", "retired out", "obstructing the field"];

/**
 * @typedef {{ code: string } & Record<string, unknown>} Reason
 * @typedef {{ ruleIndex: number, urgency: string, reason: Reason, ballIndex: number }} Ping
 * @typedef {{ match: Match, thresholds: { swing: Record<string, number> } }} Context
 */

/** The previous ball, but only if it's in the same innings (a new innings starts from nothing). */
const sameInnings = (ball, prevBall) => (prevBall && prevBall.innings === ball.innings ? prevBall : null);

/**
 * The ball `legal` legal deliveries before this one, walking back through earlier balls only.
 * Crosses the innings break (win chance is continuous across it). Returns the first ball of the
 * match if there isn't that much history yet.
 */
const legalBallsAgo = (match, ball, legal) => {
  let count = 0;
  for (let i = ball.i - 1; i >= 0; i -= 1) {
    if (match.balls[i + 1].legal) count += 1;
    if (count >= legal) return match.balls[i];
  }
  return match.balls[0];
};

/** Win chance (0-1) for `team`, from the model's view of the team batting first. */
const winChance = (ball, team, match) => (team === match.battingFirst ? ball.wpFirst : 1 - ball.wpFirst);

/** Whether the match is over after this ball, and who won (worked out from the state, not from match.result). */
const matchOver = (ball, match) => {
  if (ball.innings !== 2) return null;
  if (ball.score >= ball.target) return { winner: match.chasing };
  if (ball.wickets >= 10 || ball.legalBalls >= BALLS_PER_INNINGS) {
    return { winner: ball.score === ball.target - 1 ? null : match.battingFirst }; // null = tie
  }
  return null;
};

/**
 * A team's numbers on this ball, or null where a metric doesn't apply (e.g. runs_needed for the
 * side batting first). A null metric makes its condition false.
 */
const teamMetrics = (ball, team, match) => {
  const batting = (ball.innings === 1 ? match.battingFirst : match.chasing) === team;
  const chasing = batting && ball.innings === 2;
  const ballsLeft = BALLS_PER_INNINGS - ball.legalBalls;
  const runsNeeded = chasing ? Math.max(0, ball.target - ball.score) : null;
  return {
    runs_needed: runsNeeded,
    balls_left: batting ? ballsLeft : null,
    required_rate: chasing && ballsLeft > 0 ? (runsNeeded * 6) / ballsLeft : null,
    wickets_lost: batting ? ball.wickets : null,
    score: batting ? ball.score : null,
    win_chance: winChance(ball, team, match) * 100,
  };
};

const compare = (actual, op, value) => {
  if (actual === null) return false;
  if (op === "lt") return actual < value;
  if (op === "lte") return actual <= value;
  if (op === "eq") return actual === value;
  if (op === "gte") return actual >= value;
  return actual > value;
};

const allConditionsHold = (rule, ball, match) => {
  if (!ball) return false;
  const metrics = teamMetrics(ball, rule.team, match);
  return rule.conditions.every(({ metric, op, value }) => compare(metrics[metric], op, value));
};

const runsFor = (ball, player) => ball?.batters?.[player]?.runs ?? 0;

/** The milestone a batter crossed on this ball (prev < m <= now), or null. */
const crossed = (before, after, marks) => marks.find((mark) => before < mark && after >= mark) ?? null;

// ---------------------------------------------------------------------------------------------
// One function per rule kind. Each returns a reason ({ code, ...facts }) or null.

const playerReason = (rule, ball, prevBall) => {
  const prev = sameInnings(ball, prevBall);
  const { player } = rule;

  switch (rule.event) {
    case "walks_in": {
      // First ball they're at the crease, striker or not. `batters` lists everyone who has
      // batted this innings, so being absent from the previous ball's list means "new".
      const atCrease = ball.batter === player || ball.nonStriker === player;
      const wasIn = Boolean(prev?.batters?.[player]) || prev?.batter === player || prev?.nonStriker === player;
      return atCrease && !wasIn ? { code: "walks_in", player } : null;
    }
    case "reaches": {
      const before = runsFor(prev, player);
      const after = runsFor(ball, player);
      return before < rule.runs && after >= rule.runs ? { code: "reaches", player, runs: rule.runs, scored: after } : null;
    }
    case "dismissed":
      return ball.wicket?.playerOut === player ? { code: "dismissed", player, kind: ball.wicket.kind, bowler: ball.bowler } : null;
    case "starts_bowling":
      return ball.bowler === player && !prev?.bowlers?.[player] ? { code: "starts_bowling", player } : null;
    case "takes_wicket":
      return ball.bowler === player && ball.wicket && !NOT_BOWLERS_WICKET.includes(ball.wicket.kind)
        ? { code: "takes_wicket", player, playerOut: ball.wicket.playerOut, wickets: ball.bowlers[player]?.wickets ?? null }
        : null;
    default:
      return null;
  }
};

const matchStateReason = (rule, ball, prevBall, match) => {
  // Fire on the CROSSING: true now, not true a ball ago. Otherwise "SA need 19 off 12" would
  // ping on every ball from then on.
  if (!allConditionsHold(rule, ball, match) || allConditionsHold(rule, prevBall, match)) return null;
  const metrics = teamMetrics(ball, rule.team, match);
  return {
    code: "match_state",
    team: rule.team,
    ...Object.fromEntries(rule.conditions.map(({ metric }) => [metric, metrics[metric]])),
  };
};

const dramaReason = (rule, ball, match, thresholds) => {
  const threshold = thresholds.swing[DRAMA_PERCENTILE[rule.level]];
  const earlier = legalBallsAgo(match, ball, DRAMA_LOOKBACK);
  // At or above the level, and climbing: the game is ABOUT to turn, not already past turning.
  if (ball.swing < threshold || ball.swing <= earlier.swing) return null;

  const reason = { code: "drama", level: rule.level, swing: ball.swing, threshold };
  if (rule.direction === "any" || rule.side === null) return reason;

  const then = winChance(legalBallsAgo(match, ball, DIRECTION_LOOKBACK), rule.side, match);
  const now = winChance(ball, rule.side, match);
  if (rule.direction === "trouble" && then - now >= DIRECTION_MOVE) return { ...reason, side: rule.side, direction: "trouble", from: then, to: now };
  if (rule.direction === "comeback" && then < COMEBACK_FROM && now - then >= DIRECTION_MOVE) {
    return { ...reason, side: rule.side, direction: "comeback", from: then, to: now };
  }
  return null;
};

const phaseReason = (rule, ball, prevBall, match) => {
  switch (rule.phase) {
    case "innings_break": {
      // Decided from this ball's own state, so it fires on the last ball without peeking ahead.
      const over = ball.innings === 1 && (ball.wickets >= 10 || ball.legalBalls >= BALLS_PER_INNINGS);
      return over ? { code: "innings_break", team: match.battingFirst, score: ball.score, wickets: ball.wickets, target: ball.score + 1 } : null;
    }
    case "last_over": {
      const prev = sameInnings(ball, prevBall);
      const starts = ball.innings === 2 && ball.over === 19 && (!prev || prev.over < 19);
      if (!starts) return null;
      return { code: "last_over", team: match.chasing, runsNeeded: Math.max(0, ball.target - ball.score), ballsLeft: BALLS_PER_INNINGS - ball.legalBalls };
    }
    case "super_over":
      return ball.innings > 2 && (!prevBall || prevBall.innings <= 2) ? { code: "super_over" } : null;
    case "result": {
      const over = matchOver(ball, match);
      return over ? { code: "result", winner: over.winner } : null;
    }
    default:
      return null;
  }
};

const everyReason = (rule, ball, prevBall) => {
  switch (rule.event) {
    case "wicket":
      return ball.wicket ? { code: "wicket", playerOut: ball.wicket.playerOut, kind: ball.wicket.kind, bowler: ball.bowler } : null;
    case "boundary":
      // Off the bat only; four byes are not a boundary to a fan (same choice as eventsBetween).
      return ball.runs === 4 || ball.runs === 6 ? { code: "boundary", player: ball.batter, runs: ball.runs } : null;
    case "milestone": {
      // Only the striker scores off the bat, so only they can cross a milestone.
      const prev = sameInnings(ball, prevBall);
      const mark = crossed(runsFor(prev, ball.batter), runsFor(ball, ball.batter), MILESTONES);
      return mark ? { code: "milestone", player: ball.batter, runs: mark } : null;
    }
    default:
      return null;
  }
};

/**
 * Every rule that matches this ball.
 * @param {Rule[]} rules
 * @param {Ball} ball
 * @param {Ball | null} prevBall the ball just before (null for the first ball)
 * @param {Context} ctx
 * @returns {Ping[]}
 */
const evaluate = (rules, ball, prevBall, ctx) => {
  if (!ball) throw new Error("evaluate: no ball");
  if (!ctx?.match) throw new Error("evaluate: ctx needs the match");
  if (rules.some((rule) => rule.kind === "drama") && !ctx.thresholds?.swing) throw new Error("evaluate: drama rules need thresholds");
  const { match, thresholds } = ctx;

  return rules.flatMap((rule, ruleIndex) => {
    let reason = null;
    if (rule.kind === "player") reason = playerReason(rule, ball, prevBall);
    else if (rule.kind === "match_state") reason = matchStateReason(rule, ball, prevBall, match);
    else if (rule.kind === "drama") reason = dramaReason(rule, ball, match, thresholds);
    else if (rule.kind === "phase") reason = phaseReason(rule, ball, prevBall, match);
    else if (rule.kind === "every") reason = everyReason(rule, ball, prevBall);
    return reason ? [{ ruleIndex, urgency: rule.urgency, reason, ballIndex: ball.i }] : [];
  });
};

export { DRAMA_PERCENTILE, MILESTONES, evaluate, legalBallsAgo, teamMetrics, winChance, matchOver };
