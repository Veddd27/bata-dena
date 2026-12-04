// Replays a match ball by ball, plus the small formatting helpers every screen needs.
// Plain JavaScript with no React and no browser-only APIs, so the UI, the Vercel functions and
// the Node scripts (scripts/eval.js) can all use it.

/** @typedef {import("./types.js").Match} Match */
/** @typedef {import("./types.js").Ball} Ball */

const BALLS_PER_INNINGS = 120;
const SPEEDS = [1, 2, 4]; // seconds per over
const NOT_STARTED = -1;

// Scoreboard abbreviations. Anything not listed falls back to its first three letters.
const TEAM_SHORT = {
  India: "IND",
  Pakistan: "PAK",
  "South Africa": "SA",
  "Mumbai Indians": "MI",
  "Chennai Super Kings": "CSK",
};

const teamShort = (team) => TEAM_SHORT[team] ?? team.slice(0, 3).toUpperCase();

/** 12 legal balls -> "2.0", 14 -> "2.2". Wides and no-balls never reach this: they add no legal ball. */
const overNotation = (legalBalls) => `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`;

/** The label printed next to a delivery, e.g. "19.4". A wide and its re-bowl share a label. */
const ballLabel = (ball) => `${ball.over}.${ball.ballInOver}`;

const battingTeam = (ball, match) => (ball.innings === 1 ? match.battingFirst : match.chasing);

/**
 * "IND 141/6 (17.2) need 19 off 16". Takes the match too, because a ball doesn't carry team names.
 * @param {Ball} ball
 * @param {Match} match
 */
const scoreLine = (ball, match) => {
  const line = `${teamShort(battingTeam(ball, match))} ${ball.score}/${ball.wickets} (${overNotation(ball.legalBalls)})`;
  if (ball.innings !== 2) return line;

  const needed = ball.target - ball.score;
  const ballsLeft = BALLS_PER_INNINGS - ball.legalBalls;
  // Once the chase is won, all out, or out of balls, "need X off Y" would be nonsense.
  if (needed <= 0 || ballsLeft <= 0 || ball.wickets >= 10) return line;
  return `${line} need ${needed} off ${ballsLeft}`;
};

/**
 * Everything that happened AFTER ball i, up to and including ball j: what a fan missed while away.
 * i = -1 means "from before the first ball". Win chance before any ball is treated as an even 0.5.
 * @param {Match} match
 * @param {number} i
 * @param {number} j
 */
const eventsBetween = (match, i, j) => {
  if (!Number.isInteger(i) || !Number.isInteger(j) || i < NOT_STARTED || j >= match.balls.length) {
    throw new RangeError(`eventsBetween: bad range ${i}..${j} for ${match.balls.length} balls`);
  }
  if (j < i) throw new RangeError(`eventsBetween: j (${j}) is before i (${i})`);

  const missed = match.balls.slice(i + 1, j + 1);
  const wicketsList = missed
    .filter((ball) => ball.wicket)
    .map((ball) => ({ ...ball.wicket, bowler: ball.bowler, innings: ball.innings, at: ballLabel(ball), i: ball.i }));

  // A boundary is 4 or 6 off the bat. Byes that reach the rope score as extras and are left out
  // on purpose: fans don't celebrate them as boundaries.
  const boundaries = missed
    .filter((ball) => ball.runs === 4 || ball.runs === 6)
    .map((ball) => ({ batter: ball.batter, runs: ball.runs, innings: ball.innings, at: ballLabel(ball), i: ball.i }));

  const wpBefore = i === NOT_STARTED ? 0.5 : match.balls[i].wpFirst;
  const wpAfter = j === NOT_STARTED ? 0.5 : match.balls[j].wpFirst;

  return {
    runs: missed.reduce((sum, ball) => sum + ball.runs + ball.extras, 0),
    wickets: wicketsList,
    boundaries,
    fours: boundaries.filter((b) => b.runs === 4).length,
    sixes: boundaries.filter((b) => b.runs === 6).length,
    // Positive = the team batting first gained; the chasing side moved by the opposite amount.
    wpFirstChange: wpAfter - wpBefore,
  };
};

/**
 * The index of the ball written in cricket notation, e.g. (2, "19.1") = the first ball of the
 * chase's 20th over. Used to place the human labels (labels/<id>.json). -1 if there's no such ball.
 * @param {Match} match
 * @param {number} innings
 * @param {string} at
 */
const findBall = (match, innings, at) => match.balls.findIndex((ball) => ball.innings === innings && ballLabel(ball) === at);

/**
 * A replay controller: holds the current ball and a timer, and tells subscribers when it moves.
 * React reads it through useSyncExternalStore; tests drive it with fake timers.
 *
 * @param {Match} match
 * @param {{ setInterval?: typeof setInterval, clearInterval?: typeof clearInterval }} [timers]
 */
const createReplay = (match, timers = {}) => {
  if (!match?.balls?.length) throw new Error("createReplay: match has no balls");
  const startTimer = timers.setInterval ?? globalThis.setInterval.bind(globalThis);
  const stopTimer = timers.clearInterval ?? globalThis.clearInterval.bind(globalThis);
  const lastIndex = match.balls.length - 1;
  const listeners = new Set();
  let timer = null;

  // getState() must return the SAME object until something changes (useSyncExternalStore
  // re-renders whenever the reference changes), so state is replaced, never mutated.
  let state = { index: NOT_STARTED, ball: null, playing: false, secondsPerOver: 2, atEnd: false };

  const setState = (patch) => {
    const index = patch.index ?? state.index;
    state = { ...state, ...patch, index, ball: index === NOT_STARTED ? null : match.balls[index], atEnd: index === lastIndex };
    listeners.forEach((listener) => listener(state));
  };

  const clear = () => {
    if (timer !== null) stopTimer(timer);
    timer = null;
  };

  const tick = () => {
    if (state.index >= lastIndex) {
      clear();
      setState({ playing: false });
      return;
    }
    setState({ index: state.index + 1 });
    if (state.atEnd) {
      clear();
      setState({ playing: false });
    }
  };

  // One "over" is 6 timer ticks. Wides and no-balls make a real over a little longer, as on TV.
  const restartTimer = () => {
    clear();
    timer = startTimer(tick, (state.secondsPerOver * 1000) / 6);
  };

  const play = () => {
    if (state.playing) return;
    if (state.atEnd) setState({ index: NOT_STARTED }); // pressing play at the end starts over
    setState({ playing: true });
    restartTimer();
  };

  const pause = () => {
    clear();
    if (state.playing) setState({ playing: false });
  };

  const setSpeed = (secondsPerOver) => {
    if (!SPEEDS.includes(secondsPerOver)) throw new RangeError(`setSpeed: use one of ${SPEEDS.join(", ")}`);
    setState({ secondsPerOver });
    if (state.playing) restartTimer();
  };

  /** Jump to any ball, forwards or backwards. Playback keeps going if it was playing. */
  const seek = (index) => {
    const clamped = Math.max(NOT_STARTED, Math.min(lastIndex, Math.trunc(index)));
    setState({ index: clamped });
    if (state.atEnd) pause();
  };

  return {
    match,
    getState: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    play,
    pause,
    toggle: () => (state.playing ? pause() : play()),
    setSpeed,
    seek,
    step: (delta = 1) => seek(state.index + delta),
    destroy: () => {
      clear();
      listeners.clear();
    },
  };
};

export {
  BALLS_PER_INNINGS,
  NOT_STARTED,
  SPEEDS,
  teamShort,
  overNotation,
  ballLabel,
  battingTeam,
  scoreLine,
  eventsBetween,
  findBall,
  createReplay,
};
