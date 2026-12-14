export type PortalTarget = { api: string; issuer: string; subject: string; site: string };
export type PortalLink = PortalTarget & {siteName: string; refresh: string};
export type PortalToken = Awaited<ReturnType<typeof portalTokens>>;
export const sessionKey = "infraguard.local-session.v1";
export const portalLinkKey = (id: string) => "infraguard.portal." + id;
export function targetOf(link: PortalLink): PortalTarget {
  return {api: link.api, issuer: link.issuer, subject: link.subject, site: link.site};
}
export function sameAccount(a: PortalTarget | undefined, b: PortalTarget) {
  return !!a && a.api === b.api && a.issuer === b.issuer && a.subject === b.subject;
}
export function sameTarget(a: PortalTarget | undefined, b: PortalTarget) {
  return sameAccount(a, b) && a?.site === b.site;
}

export function httpsBase(value: string | undefined) {
  try {
    const url = new URL(value ?? "");
    if (url.protocol === "https:" && !url.username && !url.password && !url.search && !url.hash)
      return url.href.replace(/\/+$/, "");
  } catch { /* Deployment not configured. */ }
  return "";
}
export const portalApi = httpsBase(process.env.EXPO_PUBLIC_INFRAGUARD_API);
export const portalIssuer = httpsBase(process.env.EXPO_PUBLIC_INFRAGUARD_ISSUER);
export const mobileClient = "infraguard-mobile";
const uuid = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;

export class PortalError extends Error {
  readonly status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}
// Give every request its own deadline. A stalled socket must not occupy the queue
// indefinitely, and a timeout must not cancel subsequent retry attempts.
export async function withDeadline<T>(
  parent: AbortSignal | null | undefined, operation: (signal: AbortSignal) => Promise<T>, ms = 35_000,
) {
  if (parent?.aborted) throw Error("Synchronisation suspendue.");
  const controller = new AbortController();
  const cancel = () => controller.abort();
  parent?.addEventListener("abort", cancel);
  const timer = setTimeout(cancel, ms);
  try {
    return await operation(controller.signal);
  } finally {
    clearTimeout(timer);
    parent?.removeEventListener("abort", cancel);
  }
}
export async function portalJson(url: string, init: RequestInit) {
  return withDeadline(init.signal, async signal => {
    const response = await fetch(url, {...init, signal, redirect: "error"});
    if (!response.ok) throw new PortalError(response.status, "Le portail a refusé la requête (" + response.status + ").");
    return await response.json();
  }, init.body instanceof FormData ? 120_000 : 35_000);
}
export async function importDossier(target: PortalTarget, token: string, body: FormData, signal: AbortSignal) {
  const receipt = await portalJson(target.api + "/api/v1/expo-dossiers?site=" + encodeURIComponent(target.site),
    {method: "POST", headers: {Authorization: "Bearer " + token}, body, signal});
  if (!uuid.test(receipt.id) || typeof receipt.created !== "boolean") throw Error("Réception du dossier non confirmée.");
  return receipt.id as string;
}
async function beginPortalLogin(signal: AbortSignal, offlineAccess: boolean, challenge: string) {
  // A field visit can outlast the interactive SSO session. Respect realms
  // where offline access is disabled by falling back to their normal scope.
  const begin = (scope: string) => portalJson(portalIssuer + "/protocol/openid-connect/auth/device", {
    method: "POST", headers: {"Content-Type": "application/x-www-form-urlencoded"},
    body: new URLSearchParams({client_id: mobileClient, scope,
      code_challenge: challenge, code_challenge_method: "S256"}).toString(), signal,
  });
  const device = await begin(offlineAccess ? "openid profile offline_access" : "openid profile").catch(error => {
    if (offlineAccess && error instanceof PortalError && error.status === 400) return begin("openid profile");
    throw error;
  });
  const verify = httpsBase(device.verification_uri);
  if (!verify.startsWith(portalIssuer + "/") || typeof device.user_code !== "string" ||
      typeof device.device_code !== "string" || !(device.expires_in > 0))
    throw Error("Réponse du service d’identité invalide.");
  return {url: verify, code: device.user_code as string, deviceCode: device.device_code as string,
    expires: Date.now() + device.expires_in * 1000, interval: Math.max(5, Number(device.interval) || 5) * 1000};
}
export type DeviceChallenge = {code: string; url: string};

function pause(ms: number, signal: AbortSignal) {
  return new Promise<void>(resolve => {
    if (signal.aborted) return resolve();
    const timer = setTimeout(done, ms);
    function done() {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    }
    signal.addEventListener("abort", done);
  });
}

/** Only the short user code and the verified issuer URL reach the UI. */
export async function authorizeDevice(
  signal: AbortSignal, show: (challenge: DeviceChallenge) => void, offlineAccess: boolean,
  pkce: {challenge: string; verifier: string},
): Promise<PortalToken> {
  const challenge = await beginPortalLogin(signal, offlineAccess, pkce.challenge);
  if (!signal.aborted) show({code: challenge.code, url: challenge.url});
  let interval = challenge.interval;
  while (!signal.aborted && Date.now() < challenge.expires) {
    await pause(Math.min(interval, challenge.expires - Date.now()), signal);
    if (signal.aborted || Date.now() >= challenge.expires) break;
    try {
      return await portalTokens({grant_type: "urn:ietf:params:oauth:grant-type:device_code",
        device_code: challenge.deviceCode, code_verifier: pkce.verifier}, signal);
    } catch (error) {
      if (!(error instanceof PortalError)) throw error;
      if (error.message === "authorization_pending") continue;
      if (error.message === "slow_down") { interval += 5_000; continue; }
      if (error.message === "expired_token") break;
      throw Error("Connexion refusée. Demandez un nouveau code pour réessayer.");
    }
  }
  throw Error(signal.aborted ? "Connexion annulée." : "Le code a expiré. Recommencez la connexion.");
}

export async function portalTokens(params: Record<string,string>, parent?: AbortSignal) {
  const data = await withDeadline(parent, async signal => {
    const response = await fetch(portalIssuer + "/protocol/openid-connect/token", {
      method: "POST", headers: {"Content-Type": "application/x-www-form-urlencoded"},
      body: new URLSearchParams({client_id: mobileClient, ...params}).toString(), redirect: "error", signal,
    });
    const body = await response.json();
    if (!response.ok) throw new PortalError(response.status, body.error ?? "Connexion impossible.");
    return body;
  });
  if (typeof data.access_token !== "string" || !data.access_token) throw Error("Session du portail invalide.");
  return {access: data.access_token as string, refresh: data.refresh_token as string | undefined,
    expires: Date.now() + Math.max(0, (Number(data.expires_in) || 30) - 10) * 1000};
}
