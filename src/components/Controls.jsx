import { SPEEDS, ballLabel } from "../engine/replay.js";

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
          className="w-28 rounded-xl bg-flood px-4 py-2 font-semibold text-night hover:brightness-110"
        >
          {state.playing ? "Pause" : state.atEnd ? "Replay" : "Play"}
        </button>
        <span className="ml-2 text-sm text-mist">1 over per</span>
        {SPEEDS.map((seconds) => (
          <button
            key={seconds}
            type="button"
            onClick={() => replay.setSpeed(seconds)}
            aria-pressed={state.secondsPerOver === seconds}
            aria-label={`1 over every ${seconds} second${seconds === 1 ? "" : "s"}`}
            className={`rounded-lg px-3 py-1.5 text-sm ${
              state.secondsPerOver === seconds ? "bg-chalk font-semibold text-night" : "bg-stand hover:bg-line"
            }`}
          >
            {seconds}s
          </button>
        ))}
      </div>
      <input
        type="range"
        aria-label="Scrub through the match"
        aria-valuetext={state.ball ? `${state.ball.innings === 1 ? "1st" : "2nd"} innings, ball ${ballLabel(state.ball)}` : "Before the first ball"}
        min={-1}
        max={lastIndex}
        value={state.index}
        onChange={(event) => replay.seek(Number(event.target.value))}
        className="w-full accent-[#ffcf5c]"
      />
    </div>
  );
}
