import { useMemo } from "react";
import { CartesianGrid, Line, LineChart, ReferenceDot, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ballLabel, findBall } from "../engine/replay.js";

/** @typedef {import("../engine/types.js").Match} Match */

const FLOOD = "#ffcf5c";
const MIST = "#a7b3cf";
const CHALK = "#eef2fb";

// Marker shapes, drawn by Recharts at (cx, cy).
const Dot = ({ cx, cy }) => <circle cx={cx} cy={cy} r={3.5} fill={MIST} stroke="#060b1a" strokeWidth={1} />;
const Diamond = ({ cx, cy }) => <path d={`M${cx} ${cy - 7} L${cx + 7} ${cy} L${cx} ${cy + 7} L${cx - 7} ${cy} Z`} fill={FLOOD} stroke="#060b1a" strokeWidth={1.5} />;
const Flag = ({ cx }) => (
  <g>
    <line x1={cx} y1={10} x2={cx} y2={30} stroke={CHALK} strokeWidth={1.5} />
    <path d={`M${cx} 10 L${cx + 11} 14 L${cx} 18 Z`} fill={CHALK} />
  </g>
);

/**
 * Swing per ball, drawn only up to the current ball (the future would spoil the match), with
 * markers for both apps' pings, the human-labelled big moments, and the innings break.
 * @param {{ match: Match, index: number, baseline: object[], bataDena: object[], labels: { innings: number, at: string, what: string }[] }} props
 */
export default function DramaCurve({ match, index, baseline, bataDena, labels }) {
  const data = useMemo(
    () => match.balls.map((ball) => ({ i: ball.i, swing: ball.swing, label: `${ball.innings === 1 ? "1st" : "2nd"} ${ballLabel(ball)}` })),
    [match],
  );
  const shown = useMemo(() => data.map((d) => (d.i <= index ? d : { ...d, swing: null })), [data, index]);
  const inningsBreak = useMemo(() => match.balls.findIndex((ball) => ball.innings === 2) - 0.5, [match]);
  const flags = useMemo(
    () => labels.map((label) => ({ ...label, i: findBall(match, label.innings, label.at) })).filter((label) => label.i >= 0 && label.i <= index),
    [labels, match, index],
  );
  const past = (pings) => pings.filter((ping) => ping.ballIndex <= index);
  const swingAt = (i) => match.balls[i].swing;

  return (
    <figure className="flex flex-col gap-2">
      <figcaption className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="font-semibold">Drama curve</span>
        <span className="text-sm text-mist">Expected win-chance swing over the next over, ball by ball</span>
      </figcaption>
      <div className="h-52 w-full" role="img" aria-label={`Drama curve up to the current ball, with ${past(baseline).length} normal-app pings, ${past(bataDena).length} Bata Dena pings and ${flags.length} labelled big moments`}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={shown} margin={{ top: 8, right: 12, bottom: 0, left: -16 }}>
            <CartesianGrid stroke="#1b2850" vertical={false} />
            <XAxis dataKey="i" type="number" domain={[0, data.length - 1]} tick={false} stroke="#263667" />
            <YAxis domain={[0, "auto"]} tick={{ fill: MIST, fontSize: 11 }} stroke="#263667" tickFormatter={(v) => v.toFixed(2)} />
            <Tooltip
              contentStyle={{ background: "#0c1530", border: "1px solid #263667", color: CHALK }}
              labelFormatter={(i) => data[i]?.label}
              formatter={(value) => [value?.toFixed(3), "swing"]}
            />
            <ReferenceLine x={inningsBreak} stroke={MIST} strokeDasharray="4 4" label={{ value: "Innings break", fill: MIST, fontSize: 11, position: "insideTopRight" }} />
            <Line type="monotone" dataKey="swing" stroke="#ff8a7a" dot={false} strokeWidth={1.75} isAnimationActive={false} connectNulls={false} />
            {past(baseline).map((ping) => (
              <ReferenceDot key={`b${ping.ballIndex}-${ping.ruleIndex}`} x={ping.ballIndex} y={swingAt(ping.ballIndex)} shape={Dot} />
            ))}
            {past(bataDena).map((ping) => (
              <ReferenceDot key={`d${ping.ballIndex}-${ping.ruleIndex}`} x={ping.ballIndex} y={swingAt(ping.ballIndex)} shape={Diamond} />
            ))}
            {flags.map((flag) => (
              <ReferenceDot key={`f${flag.i}`} x={flag.i} y={swingAt(flag.i)} shape={Flag} />
            ))}
            {index >= 0 && <ReferenceLine x={index} stroke={FLOOD} strokeWidth={1.5} strokeOpacity={0.6} />}
          </LineChart>
        </ResponsiveContainer>
      </div>
      <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-mist" aria-label="Legend">
        <li className="flex items-center gap-2">
          <svg width="12" height="12" aria-hidden="true"><circle cx="6" cy="6" r="4" fill={MIST} /></svg>Normal app ping
        </li>
        <li className="flex items-center gap-2">
          <svg width="14" height="14" aria-hidden="true"><path d="M7 0 L14 7 L7 14 L0 7 Z" fill={FLOOD} /></svg>Bata Dena ping
        </li>
        <li className="flex items-center gap-2">
          <svg width="14" height="14" aria-hidden="true"><path d="M2 1 L2 13 M2 1 L12 4 L2 7" stroke={CHALK} fill={CHALK} strokeWidth="1.5" /></svg>
          Big moment (human label){labels.length === 0 && ": none labelled yet"}
        </li>
      </ul>
    </figure>
  );
}
