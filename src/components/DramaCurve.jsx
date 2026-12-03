import { useMemo } from "react";
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ballLabel } from "../engine/replay.js";

/** @typedef {import("../engine/types.js").Match} Match */

/**
 * Swing per ball for the whole match, with a cursor at the current ball.
 * Temporary (F4): the curve shows the future, so the real app will only draw it up to "now".
 * @param {{ match: Match, index: number }} props
 */
export default function DramaCurve({ match, index }) {
  // Built once per match, not on every tick: the cursor is the only thing that moves.
  const data = useMemo(
    () => match.balls.map((ball) => ({ i: ball.i, swing: ball.swing, label: `${ball.innings === 1 ? "1st" : "2nd"} ${ballLabel(ball)}` })),
    [match],
  );
  const inningsBreak = useMemo(() => match.balls.findIndex((ball) => ball.innings === 2) - 0.5, [match]);

  return (
    <div className="h-48 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -16 }}>
          <CartesianGrid stroke="#1e293b" vertical={false} />
          <XAxis dataKey="i" type="number" domain={[0, data.length - 1]} tick={false} stroke="#475569" />
          <YAxis domain={[0, "auto"]} tick={{ fill: "#94a3b8", fontSize: 11 }} stroke="#475569" />
          <Tooltip
            contentStyle={{ background: "#0f172a", border: "1px solid #334155" }}
            labelFormatter={(i) => data[i]?.label}
            formatter={(value) => [value.toFixed(3), "swing"]}
          />
          <ReferenceLine x={inningsBreak} stroke="#64748b" strokeDasharray="4 4" />
          <Line type="monotone" dataKey="swing" stroke="#f87171" dot={false} strokeWidth={1.5} isAnimationActive={false} />
          {index >= 0 && <ReferenceLine x={index} stroke="#fbbf24" strokeWidth={2} />}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
