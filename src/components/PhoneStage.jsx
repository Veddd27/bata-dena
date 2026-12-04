import { useEffect, useRef, useState } from "react";
import { ballLabel } from "../engine/replay.js";
import { describeReason, pingKey, URGENCY_LABEL } from "./pingText.js";
import useNarration from "./useNarration.js";

/** @typedef {import("../engine/types.js").Match} Match */

const dateLine = (iso) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

const plural = (n) => `${n} ping${n === 1 ? "" : "s"}`;

const at = (match, ping) => {
  const ball = match.balls[ping.ballIndex];
  return { clock: ball.clock, over: `${ball.innings === 1 ? "1st" : "2nd"} inns ${ballLabel(ball)}` };
};

/** A phone outline. Each time `buzz` goes up, the frame shakes once (CSS; off with reduced motion). */
function Phone({ title, subtitle, buzz = 0, children }) {
  const [shaking, setShaking] = useState(false);
  useEffect(() => {
    if (!buzz) return undefined;
    setShaking(true);
    const timer = setTimeout(() => setShaking(false), 520);
    return () => clearTimeout(timer);
  }, [buzz]);

  return (
    <figure className="mx-auto flex w-full max-w-[22rem] flex-col items-center gap-3">
      <div className={`w-full rounded-[2.75rem] border border-line bg-black p-2.5 shadow-[0_0_60px_-20px_rgb(255_207_92/0.35)] ${shaking ? "buzz" : ""}`}>
        <div className="relative flex h-[34rem] flex-col overflow-hidden rounded-[2.25rem] bg-night">
          <div aria-hidden="true" className="absolute left-1/2 top-2 z-10 h-6 w-24 -translate-x-1/2 rounded-full bg-black" />
          {children}
        </div>
      </div>
      <figcaption className="text-center">
        <div className="font-semibold">{title}</div>
        <div className="text-sm text-mist">{subtitle}</div>
      </figcaption>
    </figure>
  );
}

/** Left phone: a typical score app. Every event, newest on top, all the same weight. */
function ScoreAppScreen({ match, pings }) {
  return (
    <div className="flex h-full flex-col bg-[#eceef2] pt-10 text-[#1b1f2a]">
      <div className="border-b border-[#c9ced8] px-4 pb-2 text-xs font-semibold uppercase tracking-wide text-[#4a5265]">
        Notifications · {pings.length}
      </div>
      <ol className="flex-1 overflow-y-auto" aria-label="Normal score app notifications">
        {pings.length === 0 && <li className="p-4 text-sm text-[#4a5265]">Nothing yet.</li>}
        {[...pings].reverse().map((ping) => {
          const when = at(match, ping);
          return (
            <li key={pingKey(ping)} className="land border-b border-[#d5d9e1] bg-white px-4 py-2.5">
              <div className="flex justify-between text-[11px] text-[#4a5265]">
                <span className="font-semibold uppercase">ScoreLive</span>
                <span className="tabular-nums">{when.clock}</span>
              </div>
              <div className="text-sm">{describeReason(ping.reason)}</div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

const CARD_STYLE = {
  glance: "bg-white/8 text-chalk",
  come_now: "bg-stand/95 text-chalk ring-1 ring-flood/70",
  wake_up: "bg-siren text-night",
};

/**
 * One Bata Dena notification, styled by urgency. A button: tapping it opens the catch-up.
 * Only the NEWEST wake-up gets the full alarm card; older ones shrink to the come-now style,
 * like a real lock screen, or five of them would fill the whole phone.
 */
function Notification({ match, ping, tone, cache, read, onOpen, newest }) {
  const words = useNarration(match, ping, tone, cache);
  const when = at(match, ping);
  const title = words?.narration.title ?? describeReason(ping.reason);
  const body = words?.narration.body ?? "";
  const wake = ping.urgency === "wake_up" && newest;
  const style = wake ? "wake_up" : ping.urgency === "wake_up" ? "come_now" : ping.urgency;

  return (
    <li className="land">
      <button
        type="button"
        onClick={() => onOpen(ping)}
        aria-label={`${URGENCY_LABEL[ping.urgency]} ping at ${when.clock}: ${title}. Open catch-up.`}
        className={`w-full rounded-2xl text-left backdrop-blur transition hover:brightness-110 ${CARD_STYLE[style]} ${
          wake ? "p-5" : ping.urgency === "glance" ? "px-4 py-2.5" : "p-4"
        } ${read ? "opacity-60" : ""}`}
      >
        <div className={`flex items-center justify-between text-[11px] font-semibold uppercase tracking-wide ${wake ? "text-night/80" : "text-mist"}`}>
          <span className="flex items-center gap-1.5">
            <span aria-hidden="true" className={`inline-block h-2 w-2 rounded-full ${wake ? "bg-night" : ping.urgency === "wake_up" ? "bg-siren" : ping.urgency === "come_now" ? "bg-flood" : "bg-mist"}`} />
            Bata Dena{ping.urgency !== "glance" && ` · ${URGENCY_LABEL[ping.urgency]}`}
          </span>
          <span className="tabular-nums">{when.clock}</span>
        </div>
        <div className={`mt-1 font-semibold ${wake ? "text-xl leading-tight" : ping.urgency === "glance" ? "text-sm" : ""}`}>{title}</div>
        {ping.urgency !== "glance" && body && <div className={`mt-1 text-sm ${wake ? "" : "text-mist"}`}>{body}</div>}
        {wake && <div className="mt-3 rounded-full bg-night/15 py-1.5 text-center text-sm font-semibold">Tap for the 15-second catch-up</div>}
      </button>
    </li>
  );
}

/** Right phone: a lock screen with the simulated clock and only the pings that matter. */
function LockScreen({ match, clock, pings, tone, cache, readKeys, onOpen }) {
  return (
    <div className="flex h-full flex-col bg-gradient-to-b from-[#101a3d] via-night to-night px-3 pt-12">
      <div className="text-center">
        <div className="text-sm text-mist">{dateLine(match.date)}</div>
        <div className="text-6xl font-semibold tabular-nums tracking-tight" aria-label={`Match clock ${clock} IST`}>
          {clock}
        </div>
      </div>
      <ol className="mt-5 flex flex-1 flex-col gap-2 overflow-y-auto pb-4" aria-label="Bata Dena notifications">
        {pings.length === 0 && <li className="mt-8 text-center text-sm text-mist">Quiet. I'll tell you when it matters.</li>}
        {[...pings].reverse().map((ping, k) => (
          <Notification key={pingKey(ping)} match={match} ping={ping} tone={tone} cache={cache} read={readKeys.has(pingKey(ping))} onOpen={onOpen} newest={k === 0} />
        ))}
      </ol>
    </div>
  );
}

/**
 * The two phones. Desktop: side by side. Mobile: two tabs.
 * @param {{ match: Match, index: number, clock: string, baseline: object[], bataDena: object[], tone: string, cache: object, readKeys: Set<string>, onOpen: (ping: object) => void, playing: boolean }} props
 */
export default function PhoneStage({ match, index, clock, baseline, bataDena, tone, cache, readKeys, onOpen, playing }) {
  const [tab, setTab] = useState("bata");
  const upTo = (pings) => pings.filter((ping) => ping.ballIndex <= index);
  const shownBaseline = upTo(baseline);
  const shownBata = upTo(bataDena);

  // Buzz only when a come_now / wake_up ping lands on THIS ball during playback, not when the
  // fan scrubs past it or switches match.
  const [buzz, setBuzz] = useState(0);
  const lastBuzzed = useRef(null);
  useEffect(() => {
    const landed = shownBata.at(-1);
    if (!playing || !landed || landed.ballIndex !== index || landed.urgency === "glance") return;
    if (lastBuzzed.current === pingKey(landed)) return;
    lastBuzzed.current = pingKey(landed);
    setBuzz((n) => n + 1);
  }, [index, playing, shownBata]);

  const tabs = [
    ["normal", `Normal app (${shownBaseline.length})`],
    ["bata", `Bata Dena (${shownBata.length})`],
  ];

  return (
    <section aria-label="Two phones compared" className="flex flex-col gap-4">
      <div role="tablist" aria-label="Choose a phone" className="mx-auto flex rounded-full border border-line p-1 md:hidden">
        {tabs.map(([id, label]) => (
          <button
            key={id}
            role="tab"
            type="button"
            id={`tab-${id}`}
            aria-selected={tab === id}
            aria-controls={`panel-${id}`}
            onClick={() => setTab(id)}
            className={`rounded-full px-4 py-1.5 text-sm ${tab === id ? "bg-flood font-semibold text-night" : "text-mist"}`}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="grid gap-8 md:grid-cols-2">
        <div id="panel-normal" role="tabpanel" aria-labelledby="tab-normal" className={`${tab === "normal" ? "block" : "hidden"} md:block`}>
          <Phone title="Normal score app" subtitle={`${plural(shownBaseline.length)} so far: every wicket, fifty, innings break`}>
            <ScoreAppScreen match={match} pings={shownBaseline} />
          </Phone>
        </div>
        <div id="panel-bata" role="tabpanel" aria-labelledby="tab-bata" className={`${tab === "bata" ? "block" : "hidden"} md:block`}>
          <Phone title="Bata Dena" subtitle={`${plural(shownBata.length)} so far: only what you asked for`} buzz={buzz}>
            <LockScreen match={match} clock={clock} pings={shownBata} tone={tone} cache={cache} readKeys={readKeys} onOpen={onOpen} />
          </Phone>
        </div>
      </div>
    </section>
  );
}
