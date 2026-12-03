import { useEffect, useMemo, useState } from "react";
import { matchContext } from "../engine/validate.js";
import { EMPTY, loadSaved, mergeResult, removeRule, save } from "../savedRules.js";
import RequestBox from "./RequestBox.jsx";
import RuleChips from "./RuleChips.jsx";

/** @typedef {import("../engine/types.js").Match} Match */

/**
 * The fan's request box plus their active rules for one match.
 * @param {{ match: Match, presets: object[], onChange?: (saved: { rules: object[], quiet: object }) => void }} props
 */
export default function RequestPanel({ match, presets, onChange }) {
  const context = useMemo(() => matchContext(match), [match]);
  const [saved, setSaved] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);

  useEffect(() => {
    setSaved(loadSaved(match.id, context));
    setMessage(null);
  }, [match.id, context]);

  // The trigger engine lives above this panel (in App), so tell it whenever the rules change.
  useEffect(() => {
    onChange?.(saved);
  }, [saved, onChange]);

  const apply = (result) => {
    setSaved((current) => save(match.id, mergeResult(current, result)));
    setMessage({ tone: "echo", text: result.echo });
  };

  const submit = async (text) => {
    setBusy(true);
    try {
      const response = await fetch("/api/parse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, matchId: match.id, squads: match.squads, teams: context.teams }),
      });
      // Plain `npm run dev` has no /api: say so instead of failing silently.
      if (response.status === 404) throw new Error("Typed requests need the API (run `vercel dev`). Presets work offline.");
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? `HTTP ${response.status}`);
      if (result.clarification) {
        setMessage({ tone: "clarify", text: result.clarification });
        return false;
      }
      apply(result);
      return true;
    } catch (error) {
      setMessage({ tone: "error", text: error.message.includes("API") ? error.message : `Couldn't reach the parser: ${error.message}` });
      return false;
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="flex flex-col gap-3 rounded-lg border border-slate-800 p-4">
      <h2 className="font-semibold">What should we tell you about?</h2>
      <RequestBox presets={presets} onPreset={apply} onSubmit={submit} busy={busy} message={message} />
      <RuleChips rules={saved.rules} quiet={saved.quiet} onRemove={(index) => setSaved((current) => save(match.id, removeRule(current, index)))} />
    </section>
  );
}
