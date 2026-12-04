/**
 * End of match: how much each phone interrupted, and (from F9) how many of the human-labelled
 * big moments each caught in time. Until eval.json exists those cells say so instead of guessing.
 * @param {{ match: object, baselineCount: number, bataCount: number }} props
 */
export default function MatchSummary({ match, baselineCount, bataCount }) {
  const rows = [
    ["Normal score app", baselineCount],
    ["Bata Dena", bataCount],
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
            <th scope="col" className="py-1.5 font-medium">Pings sent</th>
            <th scope="col" className="py-1.5 font-medium">Big moments caught in time</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([name, count]) => (
            <tr key={name} className="border-t border-line">
              <th scope="row" className="py-2 font-semibold">{name}</th>
              <td className="py-2 tabular-nums">{count}</td>
              <td className="py-2 text-mist">Measured in the proof table (coming next)</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
