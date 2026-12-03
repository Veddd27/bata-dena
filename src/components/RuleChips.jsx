/** @typedef {import("../engine/types.js").Rule} Rule */

const PLAYER_EVENTS = {
  walks_in: "walks in",
  dismissed: "is out",
  starts_bowling: "comes on to bowl",
  takes_wicket: "takes a wicket",
};
const METRIC_LABELS = {
  runs_needed: "need",
  balls_left: "balls left",
  required_rate: "required rate",
  wickets_lost: "wickets down",
  score: "score",
  win_chance: "win chance",
};
const OP_SYMBOLS = { lt: "<", lte: "≤", eq: "=", gte: "≥", gt: ">" };
const URGENCY = {
  glance: { label: "glance", className: "bg-slate-700 text-slate-200" },
  come_now: { label: "come now", className: "bg-amber-400 text-slate-950" },
  wake_up: { label: "wake me", className: "bg-red-500 text-white" },
};

/** One rule in plain words, e.g. "V Kohli walks in" or "South Africa: need ≤ 19, balls left ≤ 12". */
const describeRule = (rule) => {
  switch (rule.kind) {
    case "player":
      return rule.event === "reaches" ? `${rule.player} reaches ${rule.runs}` : `${rule.player} ${PLAYER_EVENTS[rule.event]}`;
    case "match_state":
      return `${rule.team}: ${rule.conditions
        .map((c) => `${METRIC_LABELS[c.metric]} ${OP_SYMBOLS[c.op]} ${c.value}${c.metric === "win_chance" ? "%" : ""}`)
        .join(", ")}`;
    case "drama": {
      const level = `${rule.level[0].toUpperCase()}${rule.level.slice(1)} drama`;
      return rule.direction === "any" ? level : `${level}: ${rule.side} ${rule.direction === "trouble" ? "in trouble" : "fighting back"}`;
    }
    case "phase":
      return { innings_break: "Innings break", last_over: "Last over", super_over: "Super over", result: "Result" }[rule.phase];
    case "every":
      return `Every ${rule.event}`;
    default:
      return "Unknown rule";
  }
};

/**
 * @param {{ rules: Rule[], quiet: { until: string|null, allowWakeUp: boolean }, onRemove: (index: number) => void }} props
 */
export default function RuleChips({ rules, quiet, onRemove }) {
  if (!rules.length) return <p className="text-sm text-slate-500">No alerts yet. Type a request or tap a preset.</p>;
  return (
    <div className="flex flex-col gap-2">
      <ul className="flex flex-wrap gap-2">
        {rules.map((rule, index) => (
          <li key={JSON.stringify(rule)} className="flex items-center gap-2 rounded-full border border-slate-700 bg-slate-900 py-1 pl-3 pr-1 text-sm">
            <span>{describeRule(rule)}</span>
            <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${URGENCY[rule.urgency].className}`}>{URGENCY[rule.urgency].label}</span>
            <button
              type="button"
              aria-label={`Remove alert: ${describeRule(rule)}`}
              onClick={() => onRemove(index)}
              className="rounded-full px-2 text-slate-400 hover:bg-slate-700 hover:text-white"
            >
              ×
            </button>
          </li>
        ))}
      </ul>
      {quiet.until && (
        <p className="text-xs text-slate-400">
          Quiet until {quiet.until} IST{quiet.allowWakeUp ? ", unless it's a wake-me alert" : ", no exceptions"}.
        </p>
      )}
    </div>
  );
}

export { describeRule };
