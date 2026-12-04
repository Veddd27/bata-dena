/** @typedef {import("../engine/types.js").MatchIndexEntry} MatchIndexEntry */

const dateLine = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/**
 * @param {{ entries: MatchIndexEntry[], selectedId: string|null, onSelect: (id: string) => void }} props
 */
export default function MatchPicker({ entries, selectedId, onSelect }) {
  return (
    <nav aria-label="Choose a match" className="grid gap-3 sm:grid-cols-3">
      {entries.map((entry) => {
        const selected = entry.id === selectedId;
        return (
          <button
            key={entry.id}
            type="button"
            onClick={() => onSelect(entry.id)}
            aria-pressed={selected}
            className={`flex flex-col gap-1.5 rounded-2xl border p-4 text-left transition ${
              selected ? "border-flood bg-flood/10" : "border-line bg-pitch/70 hover:border-mist"
            }`}
          >
            <span className="text-xs font-semibold uppercase tracking-wide text-mist">{dateLine(entry.date)}</span>
            <span className="font-semibold leading-snug">{entry.title}</span>
            <span className="text-sm text-mist">{entry.teaser}</span>
          </button>
        );
      })}
    </nav>
  );
}
