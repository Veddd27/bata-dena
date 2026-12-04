import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import Controls from "./components/Controls.jsx";
import DramaCurve from "./components/DramaCurve.jsx";
import MatchPicker from "./components/MatchPicker.jsx";
import PingLists from "./components/PingLists.jsx";
import RequestPanel from "./components/RequestPanel.jsx";
import Scoreboard from "./components/Scoreboard.jsx";
import WinBar from "./components/WinBar.jsx";
import { baselinePings } from "./engine/baseline.js";
import { toneFor, withContext } from "./engine/facts.js";
import { DEFAULT_RULES, replayPings } from "./engine/policy.js";
import { createReplay } from "./engine/replay.js";

const fetchJson = async (path) => {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
  return response.json();
};

const noSubscribe = () => () => {};
const noState = () => null;

export default function App() {
  const [entries, setEntries] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [replay, setReplay] = useState(null);
  const [presets, setPresets] = useState({});
  const [thresholds, setThresholds] = useState(null);
  const [saved, setSaved] = useState(null);
  const [cache, setCache] = useState({});
  const [error, setError] = useState(null);

  useEffect(() => {
    fetchJson("/data/matches/index.json")
      .then((list) => {
        setEntries(list);
        setSelectedId(list[0]?.id ?? null);
      })
      .catch((err) => setError(err.message));
    fetchJson("/data/presets.json")
      .then(setPresets)
      .catch((err) => setError(err.message));
    fetchJson("/data/thresholds.json")
      .then(setThresholds)
      .catch((err) => setError(err.message));
  }, []);

  // One replay controller per chosen match; the old one's timer is stopped when it changes.
  useEffect(() => {
    if (!selectedId) return undefined;
    let controller = null;
    let cancelled = false;
    fetchJson(`/data/matches/${selectedId}.json`)
      .then((match) => {
        if (cancelled) return;
        controller = createReplay(match);
        setReplay(controller);
      })
      .catch((err) => setError(err.message));
    // Precached narrations for the presets. Missing is fine: custom requests use the API anyway.
    setCache({});
    fetchJson(`/data/cache/${selectedId}.json`)
      .then((entries) => !cancelled && setCache(entries))
      .catch(() => {});
    return () => {
      cancelled = true;
      controller?.destroy();
    };
  }, [selectedId]);

  // The controller is plain JS; this is how React re-renders whenever it moves to another ball.
  const state = useSyncExternalStore(replay?.subscribe ?? noSubscribe, replay?.getState ?? noState);

  // Both phones' pings for the WHOLE match, recomputed only when the match or the rules change
  // (a few hundred balls: well under a millisecond). The list then just filters by the current ball.
  const match = replay?.match ?? null;
  const usingDefault = !saved?.rules.length;
  const pings = useMemo(() => {
    if (!match || !thresholds) return null;
    const rules = usingDefault ? DEFAULT_RULES : saved.rules;
    return {
      baseline: baselinePings(match),
      bataDena: withContext(replayPings(match, rules, { quiet: saved?.quiet, thresholds }).delivered, rules),
    };
  }, [match, thresholds, saved, usingDefault]);
  // Hinglish in, Hinglish out: the echo is written in the fan's own style.
  const tone = toneFor(saved?.echo);

  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col gap-4 bg-slate-950 p-4 text-slate-100">
      <h1 className="text-3xl font-bold tracking-tight">Bata Dena</h1>
      {error && <div className="rounded-md bg-red-900/50 p-3 text-red-200">Couldn't load data: {error}</div>}
      <MatchPicker entries={entries} selectedId={selectedId} onSelect={setSelectedId} />
      {replay && state && replay.match.id === selectedId && (
        <>
          <RequestPanel match={replay.match} presets={presets[replay.match.id] ?? []} onChange={setSaved} />
          <Scoreboard match={replay.match} ball={state.ball} />
          <WinBar match={replay.match} ball={state.ball} />
          <Controls replay={replay} state={state} />
          {pings && <PingLists match={replay.match} index={state.index} {...pings} usingDefault={usingDefault} tone={tone} cache={cache} />}
          <DramaCurve match={replay.match} index={state.index} />
        </>
      )}
    </main>
  );
}
