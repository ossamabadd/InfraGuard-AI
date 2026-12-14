import { portalTokens, PortalError, withDeadline, type PortalToken } from "./portalSync.ts";
import { SyncHttpError } from "./remoteOutbox.ts";

/** Keep access tokens in memory. Persist a rotated refresh token only with explicit consent. */
export function createFieldApi(initial: PortalToken, onRotate?: (previous: string, next: string) => Promise<void>) {
  let token = initial;
  let refreshing: Promise<PortalToken> | undefined;
  async function access(signal?: AbortSignal | null, force = false) {
    if (signal?.aborted) throw Error("Synchronisation suspendue.");
    if (!force && token.expires > Date.now()) return token.access;
    if (!token.refresh) throw new SyncHttpError(401);
    const previous = token.refresh;
    refreshing ??= portalTokens({grant_type: "refresh_token", refresh_token: previous}, signal ?? undefined)
      .then(async next => {
        token = {...next, refresh: next.refresh ?? previous};
        if (next.refresh && next.refresh !== previous) await onRotate?.(previous, next.refresh);
        return token;
      })
      .catch(error => {
        if (error instanceof PortalError && (error.status === 401 || error.message === "invalid_grant"))
          throw new SyncHttpError(401);
        throw error;
      }).finally(() => { refreshing = undefined; });
    return (await refreshing).access;
  }

  const fetcher: typeof fetch = async (url, init = {}) => {
    const headers = new Headers(init.headers);
    for (let attempt = 0; attempt < 2; attempt++) {
      const force = attempt > 0 && headers.get("Authorization") === "Bearer " + token.access;
      headers.set("Authorization", "Bearer " + await access(init.signal, force));
      const response = await withDeadline(init.signal, signal => fetch(url, {...init, headers, signal, redirect: "error"}));
      if (response.status !== 401) return response;
    }
    throw new SyncHttpError(401);
  };
  return {access, fetcher};
}
