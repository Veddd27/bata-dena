// JSDoc typedefs for the data files Python writes and the engine reads (contract: CLAUDE.md).
// No runtime code lives here: these give the editor autocomplete and catch typos in plain JS.
// Runtime checks for anything untrusted live in validate.js.

/**
 * @typedef {object} Wicket
 * @property {string} playerOut
 * @property {string} kind        e.g. "caught", "bowled", "run out", "stumped"
 * @property {string[]} fielders  empty for bowled, lbw, ...
 */

/**
 * @typedef {object} BatterFigures
 * @property {number} runs
 * @property {number} balls  balls faced (wides don't count, no-balls do)
 */

/**
 * @typedef {object} BowlerFigures
 * @property {number} balls    legal balls bowled; overs left = 4 - balls / 6
 * @property {number} runs     runs conceded (byes and leg-byes are not charged)
 * @property {number} wickets  dismissals credited to the bowler (run outs are not)
 */

/**
 * One delivery, with the match state AFTER it.
 * @typedef {object} Ball
 * @property {number} i            index in match.balls
 * @property {1|2} innings
 * @property {number} over         0-indexed: over 19 is the 20th over
 * @property {number} ballInOver   cricket numbering: a wide at x.4 is followed by another x.4
 * @property {boolean} legal       false for wides and no-balls
 * @property {string} clock        simulated "HH:MM" (IST) when the ball is bowled
 * @property {string} batter
 * @property {string} nonStriker
 * @property {string} bowler
 * @property {number} runs         off the bat
 * @property {number} extras
 * @property {string|null} extraType  "wides" | "noballs" | "byes" | "legbyes" | "penalty" | combos like "noballs+byes"
 * @property {Wicket|null} wicket
 * @property {number} score
 * @property {number} wickets
 * @property {number} legalBalls
 * @property {number|null} target  null in innings 1
 * @property {Record<string, BatterFigures>} batters  everyone who has batted this innings
 * @property {Record<string, BowlerFigures>} bowlers
 * @property {number} wpFirst      chance the team batting first wins
 * @property {number} swing        expected |change in wpFirst| over the next 6 legal balls
 * @property {number} chaiRisk     chance of a wicket or a 0.10+ wpFirst move within 12 legal balls
 */

/**
 * @typedef {object} Match
 * @property {string} id
 * @property {string} title
 * @property {string} venue
 * @property {string} date
 * @property {string} startIST
 * @property {string} battingFirst
 * @property {string} chasing
 * @property {Record<string, string[]>} squads
 * @property {{winner: string, margin: string}} result
 * @property {Ball[]} balls
 */

/**
 * One entry of public/data/matches/index.json. Deliberately has no result: no spoilers.
 * @typedef {object} MatchIndexEntry
 * @property {string} id
 * @property {string} title
 * @property {string} date
 * @property {[string, string]} teams  [batting first, chasing]
 * @property {string} teaser
 */

/**
 * @typedef {object} Percentiles
 * @property {number} p50
 * @property {number} p70
 * @property {number} p85
 * @property {number} p95
 */

/**
 * public/data/thresholds.json
 * @typedef {object} Thresholds
 * @property {Percentiles} swing
 * @property {Percentiles} chaiRisk
 * @property {string} source
 */

export {};
