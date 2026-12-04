import { useEffect, useMemo, useState } from "react";
import { toneFor } from "../engine/facts.js";
import { matchContext } from "../engine/validate.js";
import { mergeResult, removeRule } from "../savedRules.js";
import RequestBox from "./RequestBox.jsx";
import RuleChips from "./RuleChips.jsx";

/** @typedef {import("../engine/types.js").Match} Match */

const TONES = [
  ["english", "English"],
  ["hinglish", "Hinglish"],
];

/**
 * What the fan wants to hear about. The saved rules live in App (the phones, the catch-up sheet
 * and the summary all read them); this panel only proposes changes through onChange.
 * @param {{
 *   match: Match, presets: object[],
 *   saved: { rules: object[], quiet: object, echo: string }, onChange: (change: (current: object) => object) => void,
 *   tone: "english" | "hinglish", onTone: (tone: string) => void,
 * }} props
 */
export default function RequestPanel({ match, presets, saved, onChange, tone, onTone }) {
  const context = useMemo(() => matchContext(match), [match]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);

  useEffect(() => setMessage(null), [match.id]);

  const apply = (result) => {
    onChange((current) => mergeResult(current, result));
    setMessage({ tone: "echo", text: result.echo });
    // Hinglish in, Hinglish out, unless the fan flips the toggle afterwards.
    onTone(toneFor(result.echo));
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
      if (response.status === 404) throw new Error("Typed requests need the API (run `vercel dev`). The presets work offline.");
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
    <section aria-labelledby="request-heading" className="flex flex-col gap-4 rounded-2xl border border-line bg-pitch/80 p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 id="request-heading" className="text-lg font-semibold">
          What should I tell you about?
        </h2>
        <fieldset className="flex items-center gap-1 rounded-full border border-line p-1 text-sm">
          <legend className="sr-only">Language for pings</legend>
          {TONES.map(([value, label]) => (
            <label
              key={value}
              className={`cursor-pointer rounded-full px-3 py-1 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-flood ${
                tone === value ? "bg-flood font-semibold text-night" : "text-mist hover:text-chalk"
              }`}
            >
              <input type="radio" name="tone" value={value} checked={tone === value} onChange={() => onTone(value)} className="sr-only" />
              {label}
            </label>
          ))}
        </fieldset>
      </div>
      <RequestBox presets={presets} onPreset={apply} onSubmit={submit} busy={busy} message={message} />
      <RuleChips rules={saved.rules} quiet={saved.quiet} onRemove={(index) => onChange((current) => removeRule(current, index))} />
    </section>
  );
}
