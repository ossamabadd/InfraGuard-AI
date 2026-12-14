import { AuthRequest } from "expo-auth-session";
import { authorizeDevice, mobileClient, type DeviceChallenge } from "./portalSync";

export const redirectUri = "infraguard://oauth";

/** Create a fresh PKCE pair per device flow, independent of browser login. */
export async function deviceLogin(signal: AbortSignal, show: (challenge: DeviceChallenge) => void, offlineAccess: boolean) {
  const request = new AuthRequest({clientId: mobileClient, redirectUri, usePKCE: true});
  await request.getAuthRequestConfigAsync();
  if (!request.codeChallenge || !request.codeVerifier) throw Error("Connexion sécurisée indisponible.");
  return authorizeDevice(signal, show, offlineAccess, {
    challenge: request.codeChallenge, verifier: request.codeVerifier,
  });
}
