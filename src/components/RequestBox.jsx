import { useState } from "react";
import { MAX_TEXT } from "../engine/validate.js";

/**
 * Where the fan says what they care about. Presets use stored rules (no API call), so the demo
 * works even with no network or no key; typed requests go to /api/parse.
 *
 * @param {{
 *   presets: { text: string }[],
 *   onPreset: (preset: object) => void,
 *   onSubmit: (text: string) => Promise<boolean>,  resolves true when the request became rules
 *   busy: boolean,
 *   message: { tone: "echo"|"clarify"|"error", text: string } | null,
 * }} props
 */
export default function RequestBox({ presets, onPreset, onSubmit, busy, message }) {
  const [text, setText] = useState("");

  const submit = async (event) => {
    event.preventDefault();
    if (!text.trim() || busy) return;
    // Keep the text if it didn't work, so the fan can fix it instead of retyping.
    const accepted = await onSubmit(text.trim());
    if (accepted) setText("");
  };

  const tone = {
    echo: "text-chalk",
    clarify: "text-flood",
    error: "text-siren",
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Preset requests">
        {presets.map((preset) => (
          <button
            key={preset.text}
            type="button"
            onClick={() => onPreset(preset)}
            className="rounded-full border border-line bg-stand px-4 py-1.5 text-sm text-chalk transition hover:border-flood"
          >
            {preset.text}
          </button>
        ))}
      </div>
      <form onSubmit={submit} className="flex gap-2">
        <div className="relative flex-1">
          <input
            value={text}
            onChange={(event) => setText(event.target.value)}
            maxLength={MAX_TEXT}
            placeholder="Or say it your way: Hardik ka fifty ho toh bata dena"
            aria-label="Your request, in your own words"
            className="w-full rounded-xl border border-line bg-night px-4 py-2.5 pr-16 text-chalk placeholder:text-mist/80 focus:border-flood"
          />
          <span className="pointer-events-none absolute right-3 top-3 text-xs text-mist tabular-nums" aria-hidden="true">
            {text.length}/{MAX_TEXT}
          </span>
        </div>
        <button
          type="submit"
          disabled={busy || !text.trim()}
          className="rounded-xl bg-flood px-5 font-semibold text-night transition hover:brightness-110 disabled:opacity-50"
        >
          {busy ? "Reading…" : "Bata dena"}
        </button>
      </form>
      <p aria-live="polite" className={`min-h-5 text-sm ${message ? tone[message.tone] : ""}`}>
        {message?.text}
      </p>
    </div>
  );
}
