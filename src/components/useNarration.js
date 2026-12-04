import { useEffect, useState } from "react";
import { getNarration } from "../narration.js";

/**
 * The words for one Bata Dena ping (cache, then API, then template). Null while loading.
 * getNarration remembers results per session, so the card and the catch-up sheet share one call.
 * @returns {{ narration: object, source: string } | null}
 */
export default function useNarration(match, ping, tone, cache) {
  const [state, setState] = useState(null);
  useEffect(() => {
    if (!ping) return undefined;
    let live = true;
    setState(null);
    getNarration({ match, ping, tone, cache }).then((result) => live && setState(result));
    return () => {
      live = false;
    };
  }, [match, ping, tone, cache]);
  return state;
}
