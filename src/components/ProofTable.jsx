/**
 * The proof table from public/data/eval.json: for each match, how many pings each app sent and
 * how many human-labelled big moments it caught in time, late, or missed. Written by
 * scripts/eval.js; this only displays it. The current match's rows are highlighted.
 * @param {{ report: object|null, matchId: string }} props
 */
export default function ProofTable({ report, matchId }) {
  if (!report) {
    return (
      <section aria-labelledby="proof-heading" className="rounded-2xl border border-line bg-pitch/60 p-5">
        <h2 id="proof-heading" className="text-lg font-semibold">The proof</h2>
        <p className="mt-2 text-sm text-mist">Not measured yet: the big moments still need to be labelled by a human from the highlights.</p>
      </section>
    );
  }

  const rows = [
    ...report.matches.flatMap((m) => [
      { key: `${m.id}-b`, label: m.title, sub: `${m.moments} big moments${m.id === report.tuning.tunedOn ? " · tuning match" : ""}`, app: "Normal app", r: m.baseline, current: m.id === matchId },
      { key: `${m.id}-d`, app: "Bata Dena", r: m.bataDena, current: m.id === matchId, ours: true },
    ]),
    { key: "all-b", label: "All matches", sub: `${report.overall.moments} big moments`, app: "Normal app", r: report.overall.baseline, total: true },
    { key: "all-d", app: "Bata Dena", r: report.overall.bataDena, total: true, ours: true },
  ];

  return (
    <section aria-labelledby="proof-heading" className="flex flex-col gap-3 rounded-2xl border border-line bg-pitch/60 p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="proof-heading" className="text-lg font-semibold">The proof</h2>
        <p className="text-sm text-mist">
          Request: "{report.request}". In time = a ping {report.windows.inTimeLegalBalls[0]}–{report.windows.inTimeLegalBalls[1]} balls before the moment.
        </p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[36rem] text-left text-sm">
          <thead className="text-mist">
            <tr>
              <th scope="col" className="py-2 font-medium">Match</th>
              <th scope="col" className="py-2 font-medium">App</th>
              <th scope="col" className="py-2 text-right font-medium">Pings</th>
              <th scope="col" className="py-2 text-right font-medium">In time</th>
              <th scope="col" className="py-2 text-right font-medium">Late</th>
              <th scope="col" className="py-2 text-right font-medium">Missed</th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {rows.map((row) => (
              <tr key={row.key} className={`${row.label ? "border-t border-line" : ""} ${row.current ? "bg-flood/5" : ""} ${row.total ? "font-semibold" : ""}`}>
                <td className="py-1.5 pr-3 align-top">
                  {row.label && (
                    <>
                      <div>{row.label}</div>
                      <div className="text-xs font-normal text-mist">{row.sub}</div>
                    </>
                  )}
                </td>
                <td className={`py-1.5 ${row.ours ? "text-flood" : ""}`}>{row.app}</td>
                <td className="py-1.5 text-right">{row.r.pings}</td>
                <td className="py-1.5 text-right">{row.r.inTime}</td>
                <td className="py-1.5 text-right">{row.r.late}</td>
                <td className="py-1.5 text-right">{row.r.missed}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-mist">
        Thresholds were tuned on {report.tuning.tunedOn} only; {report.tuning.untouched.join(" and ")} are reported untouched.
        {report.missingLabels.length > 0 && ` Not yet labelled: ${report.missingLabels.join(", ")}.`}
      </p>
    </section>
  );
}
