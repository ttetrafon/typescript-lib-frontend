/**
 * Coming back after a detour (e.g. signing in): the destination travels in the query string, so it survives
 * full page loads, and can be passed on through any number of steps.
 */
const RETURN_TO_PARAM = "returnTo";

/** `path` (without a query or hash of its own), carrying the place to come back to: the current one by default. */
export function withReturnTo(path: string, returnTo: string = location.pathname + location.search + location.hash): string {
  return `${path}?${new URLSearchParams({ [RETURN_TO_PARAM]: returnTo })}`;
}

/** The place to come back to, or `fallback` when there is none, or it is not on this site. */
export function getReturnTo(fallback: string): string {
  const value = new URLSearchParams(location.search).get(RETURN_TO_PARAM);
  if (!value) return fallback;

  try {
    const url = new URL(value, location.origin);
    // A path starting with `//` would be read as another site when navigated to.
    if (url.origin !== location.origin || url.pathname.startsWith("//")) return fallback;
    return url.pathname + url.search + url.hash;
  } catch {
    return fallback;
  }
}
