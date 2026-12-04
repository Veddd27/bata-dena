// Gets the words for one Bata Dena ping, cheapest first:
//   1. the precached narration (preset requests: works with no API at all)
//   2. /api/narrate (custom requests), checked again here
//   3. the template built from the facts, if the API is missing, fails, or takes over 6 seconds
// Whatever happens, the fan gets a correct notification.

import { factCheck } from "./engine/factcheck.js";
import { buildFacts, cacheKey, templateNarration } from "./engine/facts.js";
import { validateNarration } from "./engine/validate.js";

const CLIENT_TIMEOUT_MS = 6000;

// Scrubbing back and forth re-mounts the same ping: ask the API once per session, not each time.
const session = new Map();

const fetchNarration = async (match, ping, tone) => {
  const facts = buildFacts(match, ping.ballIndex, ping.lastSeen, ping);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CLIENT_TIMEOUT_MS);
  try {
    const response = await fetch("/api/narrate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ facts, tone }),
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const narration = await response.json();
    // Trust, but check: the server already did this, but it costs nothing to do again here.
    if (!validateNarration(narration).ok || !factCheck(narration, facts).ok) throw new Error("narration failed the checks");
    const source = response.headers.get("x-narrate-source") === "template" ? "template" : "api";
    return { narration, source };
  } catch {
    // No API (plain `npm run dev` returns 404), offline, slow or wrong: the template is always right.
    return { narration: templateNarration(facts, tone), source: "template" };
  } finally {
    clearTimeout(timer);
  }
};

/**
 * @param {{ match: object, ping: object, tone: "english" | "hinglish", cache: Record<string, object> }} input
 *   ping comes from withContext(): it carries rule and lastSeen
 * @returns {Promise<{ narration: object, source: "cache" | "api" | "template" }>}
 */
const getNarration = ({ match, ping, tone, cache }) => {
  const key = cacheKey({ rule: ping.rule, tone, lastSeen: ping.lastSeen, ballIndex: ping.ballIndex });
  if (cache?.[key]) return Promise.resolve({ narration: cache[key], source: "cache" });
  const sessionKey = `${match.id}|${key}`;
  if (!session.has(sessionKey)) session.set(sessionKey, fetchNarration(match, ping, tone));
  return session.get(sessionKey);
};

export { getNarration };
