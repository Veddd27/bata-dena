import { SPEEDS } from "../engine/replay.js";

/**
 * Play/pause, speed and a scrubber. -1 on the scrubber is "before the first ball".
 * @param {{ replay: ReturnType<import("../engine/replay.js").createReplay>, state: object }} props
 */
export default function Controls({ replay, state }) {
  const lastIndex = replay.match.balls.length - 1;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={replay.toggle}
          className="w-24 rounded-md bg-amber-400 px-3 py-1.5 font-semibold text-slate-950 hover:bg-amber-300"
        >
          {state.playing ? "Pause" : state.atEnd ? "Replay" : "Play"}
        </button>
        <span className="ml-2 text-sm text-slate-400">1 over per</span>
        {SPEEDS.map((seconds) => (
          <button
            key={seconds}
            type="button"
            onClick={() => replay.setSpeed(seconds)}
            className={`rounded-md px-2.5 py-1 text-sm ${
              state.secondsPerOver === seconds ? "bg-slate-200 text-slate-950" : "bg-slate-800 hover:bg-slate-700"
            }`}
          >
            {seconds}s
          </button>
        ))}
      </div>
      <input
        type="range"
        aria-label="Scrub through the match"
        min={-1}
        max={lastIndex}
        value={state.index}
        onChange={(event) => replay.seek(Number(event.target.value))}
        className="w-full accent-amber-400"
      />
    </div>
  );
}
