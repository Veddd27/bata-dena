import { teamShort } from "../engine/replay.js";

/** @typedef {import("../engine/types.js").Match} Match */
/** @typedef {import("../engine/types.js").Ball} Ball */

/**
 * Win chance for both teams as one split bar. Before the first ball it shows an even 50/50.
 * @param {{ match: Match, ball: Ball|null }} props
 */
export default function WinBar({ match, ball }) {
  const first = Math.round((ball?.wpFirst ?? 0.5) * 100);
  return (
    <div>
      <div className="flex justify-between text-sm font-medium tabular-nums">
        <span>
          {teamShort(match.battingFirst)} {first}%
        </span>
        <span className="text-slate-400">win chance</span>
        <span>
          {100 - first}% {teamShort(match.chasing)}
        </span>
      </div>
      <div className="mt-1 flex h-3 overflow-hidden rounded-full bg-slate-800">
        <div className="bg-sky-500 transition-all duration-150" style={{ width: `${first}%` }} />
        <div className="flex-1 bg-emerald-500" />
      </div>
    </div>
  );
}
