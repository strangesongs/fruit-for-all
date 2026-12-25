// What to tell people when finds can't load (pure, tested). The map keeps the state
// (map.jsx), components/ConnectionNote.jsx prints the words, and the sidebar hears about it
// through `ffa:load-state` so the shelf and bar never say "nothing here" when the truth is
// "couldn't look".

// A load still running after this long gets a "slow connection" line.
export const SLOW_AFTER_MS = 5000;

/** False only when the browser is sure there's no network ("online" can still mean no signal). */
export function isOnline(nav = typeof navigator !== 'undefined' ? navigator : null) {
  return !(nav && nav.onLine === false);
}

/** Thrown for an answer that isn't a list of finds, so it's told apart from "no answer". */
export class LoadError extends Error {
  constructor(status) {
    super(`HTTP ${status}`);
    this.name = 'LoadError';
    this.status = status;
  }
}

/**
 * Why a load failed:
 *   'server'      it answered, but not with finds (our side)
 *   'timeout'     no answer in time (fetchWithTimeout aborts; a cancelled request never gets here)
 *   'unreachable' no connection to the server at all
 */
export function failureKind(error) {
  if (error && (error.name === 'LoadError' || error instanceof SyntaxError)) return 'server';
  if (error && error.name === 'AbortError') return 'timeout';
  return 'unreachable';
}

/**
 * The note on the map: { title, body, retry } or null when there's nothing to say.
 *   online    isOnline()
 *   failure   failureKind() of the last load, or null
 *   slow      a load has been running longer than SLOW_AFTER_MS
 *   hasFinds  the map already has finds on it
 *   savedAgo  finds in view are saved copies (utils/savedFinds.js), from this long ago: "2 days ago"
 */
export function connectionNote({ online = true, failure = null, slow = false, hasFinds = false, savedAgo = null } = {}) {
  const saved = savedAgo ? `showing finds saved ${savedAgo}. some may have changed.` : '';
  if (!online) {
    return {
      title: 'you’re offline.',
      body: saved || (hasFinds
        ? 'the finds already on the map are still here. the rest will load when you’re back.'
        : 'finds will load when you’re back online.'),
      retry: true,
    };
  }
  if (failure) {
    const title = saved ? 'couldn’t load the latest finds.' : hasFinds ? 'couldn’t load more finds.' : 'couldn’t load the finds.';
    const why = failure === 'server' ? `the trouble is on our end.${saved ? '' : ' try again soon.'}`
      : failure === 'timeout' ? 'the connection is very slow here.' : 'check your connection.';
    return { title, body: saved ? `${why} ${saved}` : why, retry: true };
  }
  if (slow) return { title: 'slow connection.', body: saved ? `still loading. ${saved}` : 'still loading finds…', retry: false };
  return null;
}

/** The bar's and Jelly panel's line for a view with no finds in it. */
export function emptyViewLine({ loading = false, trouble = false } = {}) {
  if (trouble) return 'finds haven’t loaded';
  if (loading) return 'loading finds…';
  return 'nothing logged in view yet';
}
