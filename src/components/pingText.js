// Short plain-text lines for pings: what the normal score app shows, and what a Bata Dena card
// shows while its narration is loading. Shared so both phones describe events the same way.

/** @typedef {import("../engine/triggers.js").Reason} Reason */

const pct = (x) => `${Math.round(x * 100)}%`;

/** One line per reason code, in a score app's flat voice. */
const describeReason = (reason) => {
  switch (reason.code) {
    case "walks_in":
      return `${reason.player} walks in`;
    case "reaches":
      return `${reason.player} reaches ${reason.runs}`;
    case "dismissed":
      return `${reason.player} out (${reason.kind})`;
    case "starts_bowling":
      return `${reason.player} comes on to bowl`;
    case "takes_wicket":
      return `${reason.player} takes the wicket of ${reason.playerOut}`;
    case "match_state":
      return `${reason.team}: the situation you asked about`;
    case "drama":
      return reason.direction ? `${reason.side} ${reason.direction === "trouble" ? "in trouble" : "fighting back"}: ${pct(reason.from)} to ${pct(reason.to)}` : "The game is about to turn";
    case "innings_break":
      return `Innings break: ${reason.team} ${reason.score}/${reason.wickets}`;
    case "last_over":
      return `Last over: ${reason.team} need ${reason.runsNeeded}`;
    case "super_over":
      return "Super over";
    case "result":
      return reason.winner ? `${reason.winner} win` : "Match tied";
    case "wicket":
      return `WICKET: ${reason.playerOut} (${reason.kind})`;
    case "boundary":
      return `${reason.runs === 6 ? "SIX" : "FOUR"}: ${reason.player}`;
    case "milestone":
      return `${reason.player} reaches ${reason.runs}`;
    default:
      return reason.code;
  }
};

/** A ping's stable React key and identity (same ping, same key, across renders). */
const pingKey = (ping) => `${ping.ruleIndex}-${ping.ballIndex}-${ping.reason.code}`;

const URGENCY_LABEL = { glance: "Glance", come_now: "Come now", wake_up: "Wake up" };

export { URGENCY_LABEL, describeReason, pingKey };
