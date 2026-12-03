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
    echo: "text-emerald-300",
    clarify: "text-amber-300",
    error: "text-red-300",
  };

  return (
    <div className="flex flex-col gap-3">
      <form onSubmit={submit} className="flex gap-2">
        <div className="relative flex-1">
          <input
            value={text}
            onChange={(event) => setText(event.target.value)}
            maxLength={MAX_TEXT}
            placeholder="Kohli aaye toh bata dena…"
            aria-label="What should we tell you about?"
            className="w-full rounded-md border border-slate-700 bg-slate-900 px-3 py-2 pr-14 placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
          />
          <span className="pointer-events-none absolute right-2 top-2.5 text-xs text-slate-500 tabular-nums">
            {text.length}/{MAX_TEXT}
          </span>
        </div>
        <button
          type="submit"
          disabled={busy || !text.trim()}
          className="rounded-md bg-amber-400 px-4 font-semibold text-slate-950 hover:bg-amber-300 disabled:opacity-50"
        >
          {busy ? "…" : "Bata dena"}
        </button>
      </form>
      <div className="flex flex-wrap gap-2">
        {presets.map((preset) => (
          <button
            key={preset.text}
            type="button"
            onClick={() => onPreset(preset)}
            className="rounded-full border border-slate-700 px-3 py-1 text-sm text-slate-300 hover:border-amber-400 hover:text-white"
          >
            {preset.text}
          </button>
        ))}
      </div>
      {message && <p className={`text-sm ${tone[message.tone]}`}>{message.text}</p>}
    </div>
  );
}
