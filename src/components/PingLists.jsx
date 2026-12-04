import { useEffect, useState } from "react";
import { ballLabel } from "../engine/replay.js";
import { getNarration } from "../narration.js";

/** @typedef {import("../engine/types.js").Match} Match */
/** @typedef {import("../engine/triggers.js").Ping} Ping */

// Plain-text placeholder for F6. The narrator (F7) turns reasons into real sentences; this only
// lists the code and its facts so the trigger engine can be checked by eye.
const pct = (x) => `${Math.round(x * 100)}%`;
const describeReason = (reason) => {
  switch (reason.code) {
    case "walks_in":
      return `${reason.player} walks in`;
    case "reaches":
      return `${reason.player} reaches ${reason.runs}`;
    case "dismissed":
      return `${reason.player} out (${reason.kind})`;
    case "starts_bowling":
      return `${reason.player} comes on to bowl`;
    case "takes_wicket":
      return `${reason.player} takes ${reason.playerOut}'s wicket`;
    case "match_state":
      return `${reason.team}: ${Object.entries(reason)
        .filter(([key]) => !["code", "team"].includes(key))
        .map(([key, value]) => `${key} ${Math.round(value * 10) / 10}`)
        .join(", ")}`;
    case "drama":
      return reason.direction ? `Drama (${reason.level}): ${reason.side} ${reason.direction} ${pct(reason.from)} to ${pct(reason.to)}` : `Drama (${reason.level}): swing ${reason.swing.toFixed(3)}`;
    case "innings_break":
      return `Innings break: ${reason.team} ${reason.score}/${reason.wickets}`;
    case "last_over":
      return `Last over: ${reason.team} need ${reason.runsNeeded}`;
    case "super_over":
      return "Super over";
    case "result":
      return reason.winner ? `Result: ${reason.winner} win` : "Result: tie";
    case "wicket":
      return `Wicket: ${reason.playerOut} (${reason.kind})`;
    case "boundary":
      return `${reason.runs === 6 ? "Six" : "Four"}: ${reason.player}`;
    case "milestone":
      return `${reason.player} reaches ${reason.runs}`;
    default:
      return reason.code;
  }
};

/** One Bata Dena ping in words: cache, then API, then template (see narration.js). */
function NarratedPing({ match, ping, tone, cache }) {
  const [state, setState] = useState(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let live = true;
    setState(null);
    getNarration({ match, ping, tone, cache }).then((result) => live && setState(result));
    return () => {
      live = false;
    };
  }, [match, ping, tone, cache]);

  if (!state) return <span className="text-slate-500">{describeReason(ping.reason)} …</span>;
  const { narration, source } = state;
  return (
    <span className="inline-flex flex-col gap-1">
      <button type="button" className="text-left" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        <span className="font-semibold">{narration.title}</span> <span className="text-xs text-slate-500">({source})</span>
        <br />
        <span>{narration.body}</span>
      </button>
      {open && (
        <span className="flex flex-col gap-0.5 border-l border-slate-700 pl-2 text-xs text-slate-300">
          {narration.catchup.map((line) => (
            <span key={line}>• {line}</span>
          ))}
          <span className="text-slate-400">Watch next: {narration.watchNext}</span>
        </span>
      )}
    </span>
  );
}

function PingList({ title, pings, match, note, narrate }) {
  return (
    <div className="flex flex-1 flex-col gap-2 rounded-lg border border-slate-800 p-3">
      <h3 className="font-semibold">
        {title} <span className="text-sm font-normal text-slate-400">({pings.length})</span>
      </h3>
      {note && <p className="text-xs text-slate-400">{note}</p>}
      {pings.length === 0 ? (
        <p className="text-sm text-slate-500">No pings yet.</p>
      ) : (
        <ol className="flex flex-col gap-1 text-sm">
          {pings.map((ping) => {
            const ball = match.balls[ping.ballIndex];
            return (
              <li key={`${ping.ruleIndex}-${ping.ballIndex}-${ping.reason.code}`}>
                <span className="text-slate-400">
                  {ball.clock} · {ball.innings === 1 ? "1st" : "2nd"} {ballLabel(ball)}
                </span>{" "}
                {ping.urgency !== "come_now" && <span className="text-slate-400">[{ping.urgency}] </span>}
                {narrate ? <NarratedPing match={match} ping={ping} {...narrate} /> : describeReason(ping.reason)}
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}

/**
 * The two phones, as plain lists for now: what a normal score app sent vs what Bata Dena sent,
 * up to the current ball. Everything is worked out for the whole match up front (it's cheap),
 * then filtered by index, so seeking backwards just shows fewer pings.
 * @param {{ match: Match, index: number, baseline: Ping[], bataDena: Ping[], usingDefault: boolean, tone: string, cache: object }} props
 */
export default function PingLists({ match, index, baseline, bataDena, usingDefault, tone, cache }) {
  const upTo = (pings) => pings.filter((ping) => ping.ballIndex <= index);
  return (
    <section className="flex flex-col gap-3 sm:flex-row">
      <PingList title="Normal score app" pings={upTo(baseline)} match={match} />
      <PingList
        title="Bata Dena"
        pings={upTo(bataDena)}
        match={match}
        narrate={{ tone, cache }}
        note={usingDefault ? "No request yet, so using the default: tell me when it matters." : null}
      />
    </section>
  );
}
