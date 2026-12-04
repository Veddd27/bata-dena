import { useState } from "react";

/**
 * Turn a probability into the odds a fan reads: 0.2 -> "about a 1 in 5 chance", 0.7 -> "about
 * 7 in 10". Odds stay whole numbers so they never sound more precise than the model is.
 */
const odds = (p) => {
  if (p < 0.05) return "less than a 1 in 20 chance"; // also guards 1 / 0 at the last ball
  return p < 0.5 ? `about a 1 in ${Math.max(2, Math.round(1 / p))} chance` : `about a ${Math.round(p * 10)} in 10 chance`;
};

/**
 * chaiRisk = the model's chance of a wicket or a 10-point win-chance swing in the next 12 legal
 * balls, i.e. exactly "the next 2 overs". The verdict uses the same percentiles as the drama
 * levels, so "Stay put" means this moment is riskier than 85% of ordinary balls.
 */
const answer = (ball, thresholds, over) => {
  if (!ball) return "The match hasn't started yet. Plenty of time.";
  if (over) return "The match is over. Chai is on the house.";
  const p = ball.chaiRisk;
  const { p50, p85 } = thresholds.chaiRisk;
  if (p < p50) return `Go make chai: ${odds(p)} you miss something big in the next 2 overs.`;
  if (p < p85) return `Quick chai only: ${odds(p)} you miss something big in the next 2 overs.`;
  return `Stay put: ${odds(p)} something big happens in the next 2 overs.`;
};

/** @param {{ ball: object|null, thresholds: object, over: boolean }} props */
export default function ChaiButton({ ball, thresholds, over }) {
  const [reply, setReply] = useState(null);
  return (
    <div className="flex flex-wrap items-center gap-3">
      <button
        type="button"
        onClick={() => setReply(answer(ball, thresholds, over))}
        className="rounded-xl border border-flood/70 px-4 py-2 font-semibold text-flood transition hover:bg-flood hover:text-night"
      >
        Can I step away for 2 overs?
      </button>
      <p aria-live="polite" className="text-sm">
        {reply}
      </p>
    </div>
  );
}
