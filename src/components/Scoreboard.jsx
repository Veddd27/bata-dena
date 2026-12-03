import { ballLabel, overNotation, scoreLine } from "../engine/replay.js";

/** @typedef {import("../engine/types.js").Match} Match */
/** @typedef {import("../engine/types.js").Ball} Ball */

/** What happened on this delivery, in scorer's shorthand. */
const describeBall = (ball) => {
  if (ball.wicket) return `OUT: ${ball.wicket.playerOut}, ${ball.wicket.kind}`;
  const kind = ball.extraType ?? "";
  if (kind.includes("wides")) return `wide${ball.extras > 1 ? ` (${ball.extras})` : ""}`;
  if (kind.includes("noballs")) return `no-ball${ball.runs ? `, ${ball.runs} off the bat` : ""}`;
  if (kind.includes("byes")) return `${ball.extras} ${kind.includes("legbyes") ? "leg-bye" : "bye"}${ball.extras === 1 ? "" : "s"}`;
  if (ball.runs === 0) return "dot ball";
  return `${ball.runs} run${ball.runs === 1 ? "" : "s"}${ball.runs >= 4 ? "!" : ""}`;
};

const BatterLine = ({ name, figures, onStrike }) => (
  <div className="flex justify-between">
    <span>
      {name}
      {onStrike ? " *" : ""}
    </span>
    <span className="tabular-nums">
      {figures.runs} ({figures.balls})
    </span>
  </div>
);

/**
 * @param {{ match: Match, ball: Ball|null }} props
 */
export default function Scoreboard({ match, ball }) {
  if (!ball) {
    return (
      <div className="rounded-lg bg-slate-900 p-4">
        <div className="text-lg font-semibold">{match.title}</div>
        <div className="text-slate-400">
          {match.venue}. Starts {match.startIST} IST, {match.battingFirst} bat first.
        </div>
      </div>
    );
  }

  const bowler = ball.bowlers[ball.bowler];
  return (
    <div className="rounded-lg bg-slate-900 p-4">
      <div className="flex items-baseline justify-between">
        <div className="text-2xl font-bold tabular-nums">{scoreLine(ball, match)}</div>
        <div className="text-sm text-slate-400 tabular-nums">{ball.clock} IST</div>
      </div>
      <div className="mt-1 text-sm text-amber-300">
        {ballLabel(ball)}: {describeBall(ball)}
      </div>
      <div className="mt-3 grid gap-4 text-sm sm:grid-cols-2">
        <div>
          <BatterLine name={ball.batter} figures={ball.batters[ball.batter]} onStrike />
          <BatterLine name={ball.nonStriker} figures={ball.batters[ball.nonStriker]} />
        </div>
        <div className="flex justify-between">
          <span>{ball.bowler}</span>
          <span className="tabular-nums">
            {overNotation(bowler.balls)} ov, {bowler.runs} runs, {bowler.wickets} wkt
          </span>
        </div>
      </div>
    </div>
  );
}
