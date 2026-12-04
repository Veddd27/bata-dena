import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import CatchupSheet from "./components/CatchupSheet.jsx";
import ChaiButton from "./components/ChaiButton.jsx";
import Controls from "./components/Controls.jsx";
import DramaCurve from "./components/DramaCurve.jsx";
import MatchPicker from "./components/MatchPicker.jsx";
import MatchSummary from "./components/MatchSummary.jsx";
import PhoneStage from "./components/PhoneStage.jsx";
import ProofTable from "./components/ProofTable.jsx";
import { pingKey } from "./components/pingText.js";
import RequestPanel from "./components/RequestPanel.jsx";
import Scoreboard from "./components/Scoreboard.jsx";
import WinBar from "./components/WinBar.jsx";
import { baselinePings } from "./engine/baseline.js";
import { withContext } from "./engine/facts.js";
import { DEFAULT_RULES, addMinutes, replayPings } from "./engine/policy.js";
import { createReplay } from "./engine/replay.js";
import { matchContext } from "./engine/validate.js";
import { EMPTY, loadSaved, save } from "./savedRules.js";

// Human-labelled big moments, labels/<id>.json. Bundled at build time (they're tiny), and an
// empty folder simply means no flags yet. Vite-only, which is fine here: this is UI code.
const LABELS = Object.fromEntries(
  Object.entries(import.meta.glob("../labels/*.json", { eager: true, import: "default" })).map(([path, list]) => [path.split("/").at(-1).replace(".json", ""), list]),
);

const RESULT_ONLY = { rules: [{ kind: "phase", phase: "result", urgency: "glance" }], echo: "Got it: just the result, nothing else." };
const SNOOZE_MINUTES = 30;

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
  const [cache, setCache] = useState({});
  const [proof, setProof] = useState(null);
  const [error, setError] = useState(null);

  // The fan's side of things, per match: rules, tone, snoozes, which pings they've opened.
  const [saved, setSaved] = useState(EMPTY);
  const [tone, setTone] = useState("english");
  const [snoozes, setSnoozes] = useState([]);
  const [readKeys, setReadKeys] = useState(() => new Set());
  const [openPing, setOpenPing] = useState(null);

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
    // The proof table. Missing until scripts/eval.js has run with human labels.
    fetchJson("/data/eval.json")
      .then(setProof)
      .catch(() => setProof(null));
    fetchJson("/data/thresholds.json")
      .then(setThresholds)
      .catch((err) => setError(err.message));
  }, []);

  // One replay controller per chosen match; the old one's timer stops when it changes.
  useEffect(() => {
    if (!selectedId) return undefined;
    let controller = null;
    let cancelled = false;
    setCache({});
    setSnoozes([]);
    setReadKeys(new Set());
    setOpenPing(null);
    fetchJson(`/data/matches/${selectedId}.json`)
      .then((match) => {
        if (cancelled) return;
        controller = createReplay(match);
        setReplay(controller);
        setSaved(loadSaved(match.id, matchContext(match)));
      })
      .catch((err) => setError(err.message));
    // Precached narrations for the presets. Missing is fine: custom requests use the API.
    fetchJson(`/data/cache/${selectedId}.json`)
      .then((list) => !cancelled && setCache(list))
      .catch(() => {});
    return () => {
      cancelled = true;
      controller?.destroy();
    };
  }, [selectedId]);

  const state = useSyncExternalStore(replay?.subscribe ?? noSubscribe, replay?.getState ?? noState);
  const match = replay?.match ?? null;
  const ready = Boolean(match && state && thresholds && match.id === selectedId);

  // Takes a function of the CURRENT rules, so two quick taps (two presets) both land instead of
  // the second overwriting the first from a stale copy.
  const updateSaved = useCallback((change) => setSaved((current) => save(match.id, change(current))), [match]);

  // Both phones' pings for the WHOLE match, recomputed only when the match or the fan's wishes
  // change. Rendering then just filters by the current ball, so scrubbing back works for free.
  const usingDefault = !saved.rules.length;
  const pings = useMemo(() => {
    if (!match || !thresholds) return null;
    const rules = usingDefault ? DEFAULT_RULES : saved.rules;
    return {
      baseline: baselinePings(match),
      bataDena: withContext(replayPings(match, rules, { quiet: saved.quiet, snoozes, thresholds }).delivered, rules),
    };
  }, [match, thresholds, saved, usingDefault, snoozes]);

  const closeSheet = () => setOpenPing(null);
  const markRead = (ping) => setReadKeys((keys) => new Set(keys).add(pingKey(ping)));
  const sheetActions = {
    onWatching: () => {
      markRead(openPing);
      closeSheet();
    },
    onSnooze: () => {
      // Snooze from where the replay is NOW (the fan may open an old ping later on).
      if (state.index >= 0) setSnoozes((list) => [...list, { fromBall: state.index, until: addMinutes(state.ball.clock, SNOOZE_MINUTES) }]);
      markRead(openPing);
      closeSheet();
    },
    onJustResult: () => {
      updateSaved((current) => ({ ...current, ...RESULT_ONLY }));
      setTone("english");
      closeSheet();
    },
  };

  return (
    <div className="mx-auto flex min-h-screen max-w-6xl flex-col gap-8 px-4 py-8 sm:px-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-4xl font-bold tracking-tight">
          Bata <span className="text-flood">Dena</span>
        </h1>
        <p className="text-lg text-mist">Your friend who watches the match for you.</p>
      </header>

      {error && (
        <div role="alert" className="rounded-xl border border-siren/60 p-3 text-siren">
          Couldn't load data: {error}
        </div>
      )}

      <MatchPicker entries={entries} selectedId={selectedId} onSelect={setSelectedId} />

      {ready && pings && (
        <main className="flex flex-col gap-8">
          <RequestPanel match={match} presets={presets[match.id] ?? []} saved={saved} onChange={updateSaved} tone={tone} onTone={setTone} />

          {usingDefault && <p className="-mt-4 text-sm text-mist">No request yet, so Bata Dena uses the default: tell me when it matters.</p>}

          <PhoneStage
            match={match}
            index={state.index}
            clock={state.ball?.clock ?? match.startIST}
            baseline={pings.baseline}
            bataDena={pings.bataDena}
            tone={tone}
            cache={cache}
            readKeys={readKeys}
            onOpen={setOpenPing}
            playing={state.playing}
          />

          <section aria-label="The match" className="flex flex-col gap-5 rounded-2xl border border-line bg-pitch/60 p-5">
            <Scoreboard match={match} ball={state.ball} />
            <WinBar match={match} ball={state.ball} />
            <Controls replay={replay} state={state} />
            <ChaiButton key={match.id} ball={state.ball} thresholds={thresholds} over={state.atEnd} />
            <DramaCurve match={match} index={state.index} baseline={pings.baseline} bataDena={pings.bataDena} labels={LABELS[match.id] ?? []} />
          </section>

          {state.atEnd && (
            <MatchSummary match={match} baselineCount={pings.baseline.length} bataCount={pings.bataDena.length} proof={proof?.matches.find((m) => m.id === match.id) ?? null} />
          )}

          <ProofTable report={proof} matchId={match.id} />
        </main>
      )}

      {ready && <CatchupSheet match={match} ping={openPing} tone={tone} cache={cache} onClose={closeSheet} {...sheetActions} />}
    </div>
  );
}
