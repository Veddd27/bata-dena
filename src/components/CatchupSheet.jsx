import { useEffect, useRef } from "react";
import { describeReason } from "./pingText.js";
import useNarration from "./useNarration.js";

/**
 * The 15-second catch-up when the fan taps a Bata Dena ping. A native <dialog>: focus moves in
 * and is trapped while open, Escape closes it, and focus returns to the card afterwards.
 * @param {{ match: object, ping: object|null, tone: string, cache: object, onClose: () => void, onWatching: () => void, onSnooze: () => void, onJustResult: () => void }} props
 */
export default function CatchupSheet({ match, ping, tone, cache, onClose, onWatching, onSnooze, onJustResult }) {
  const dialog = useRef(null);
  const words = useNarration(match, ping, tone, cache);

  useEffect(() => {
    const element = dialog.current;
    if (ping && !element.open) element.showModal();
    if (!ping && element.open) element.close();
  }, [ping]);

  const narration = words?.narration;
  const action = "rounded-xl px-4 py-2.5 font-semibold transition hover:brightness-110";

  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      aria-labelledby="catchup-title"
      className="m-auto w-[min(32rem,calc(100vw-2rem))] rounded-3xl border border-line bg-pitch p-0 text-chalk shadow-2xl"
    >
      {ping && (
        <div className="flex flex-col gap-4 p-6">
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="text-xs font-semibold uppercase tracking-wide text-flood">Catch-up · {match.balls[ping.ballIndex].clock}</div>
              <h2 id="catchup-title" className="mt-1 text-xl font-semibold">
                {narration?.title ?? describeReason(ping.reason)}
              </h2>
              {narration && <p className="mt-1 text-mist">{narration.body}</p>}
            </div>
            <button type="button" onClick={onClose} aria-label="Close catch-up" className="rounded-full px-2 text-2xl leading-none text-mist hover:text-chalk">
              ×
            </button>
          </div>
          {narration ? (
            <>
              <section aria-label="What you missed">
                <h3 className="text-sm font-semibold text-mist">What you missed</h3>
                <ul className="mt-2 flex flex-col gap-2">
                  {narration.catchup.map((line) => (
                    <li key={line} className="rounded-xl bg-stand px-4 py-2.5">
                      {line}
                    </li>
                  ))}
                </ul>
              </section>
              <section aria-label="Watch next" className="rounded-xl border border-flood/50 px-4 py-3">
                <h3 className="text-sm font-semibold text-flood">Watch next</h3>
                <p className="mt-1">{narration.watchNext}</p>
              </section>
            </>
          ) : (
            <p className="text-mist">Getting the catch-up…</p>
          )}
          <div className="grid gap-2 sm:grid-cols-3">
            <button type="button" onClick={onWatching} className={`${action} bg-flood text-night`}>
              Watching now
            </button>
            <button type="button" onClick={onSnooze} className={`${action} bg-stand text-chalk`}>
              Snooze 30 min
            </button>
            <button type="button" onClick={onJustResult} className={`${action} bg-stand text-chalk`}>
              Just the result
            </button>
          </div>
          {words && <p className="text-xs text-mist">Written from {words.source === "cache" ? "a saved narration" : words.source === "api" ? "the live narrator" : "the match facts (template)"}; every number is checked against the match.</p>}
        </div>
      )}
    </dialog>
  );
}
