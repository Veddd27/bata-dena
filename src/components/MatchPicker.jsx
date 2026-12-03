/** @typedef {import("../engine/types.js").MatchIndexEntry} MatchIndexEntry */

/**
 * @param {{ entries: MatchIndexEntry[], selectedId: string|null, onSelect: (id: string) => void }} props
 */
export default function MatchPicker({ entries, selectedId, onSelect }) {
  return (
    <div className="grid gap-2 sm:grid-cols-3">
      {entries.map((entry) => (
        <button
          key={entry.id}
          type="button"
          onClick={() => onSelect(entry.id)}
          className={`rounded-lg border p-3 text-left transition ${
            entry.id === selectedId
              ? "border-amber-400 bg-amber-400/10"
              : "border-slate-700 bg-slate-900 hover:border-slate-500"
          }`}
        >
          <div className="text-sm font-semibold">{entry.title}</div>
          <div className="mt-1 text-xs text-slate-400">{entry.teaser}</div>
        </button>
      ))}
    </div>
  );
}
