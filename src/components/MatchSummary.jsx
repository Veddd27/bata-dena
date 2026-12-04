/**
 * End of match: how much each phone interrupted, and how many of the human-labelled big moments
 * each caught in time (from public/data/eval.json, default request). Without labels it says so.
 * @param {{ match: object, baselineCount: number, bataCount: number, proof: object|null }} props
 */
export default function MatchSummary({ match, baselineCount, bataCount, proof }) {
  const caught = (r) => (proof ? `${r.inTime} of ${proof.moments}` : "Not measured yet (needs labels)");
  const rows = [
    ["Normal score app", baselineCount, proof?.baseline],
    ["Bata Dena", bataCount, proof?.bataDena],
  ];
  return (
    <section aria-labelledby="summary-heading" className="land rounded-2xl border border-flood/60 bg-pitch p-5">
      <h2 id="summary-heading" className="text-lg font-semibold">
        Full time: {match.result.winner} won by {match.result.margin}
      </h2>
      <table className="mt-3 w-full text-left text-sm">
        <thead className="text-mist">
          <tr>
            <th scope="col" className="py-1.5 font-medium">App</th>
            <th scope="col" className="py-1.5 font-medium">Pings you got</th>
            <th scope="col" className="py-1.5 font-medium">Big moments caught in time</th>
          </tr>
        </thead>
        <tbody className="tabular-nums">
          {rows.map(([name, count, r]) => (
            <tr key={name} className="border-t border-line">
              <th scope="row" className="py-2 font-semibold">{name}</th>
              <td className="py-2">{count}</td>
              <td className={`py-2 ${proof ? "" : "text-mist"}`}>{caught(r ?? {})}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {proof && <p className="mt-2 text-xs text-mist">Caught in time is measured for the default request, "tell me when it matters". Pings you got follow your own request.</p>}
    </section>
  );
}
