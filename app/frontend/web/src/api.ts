import Keycloak from "keycloak-js";

const { VITE_KEYCLOAK_URL: url, VITE_KEYCLOAK_REALM: realm, VITE_KEYCLOAK_CLIENT_ID: clientId } = import.meta.env;
export const auth = url && realm && clientId ? new Keycloak({url, realm, clientId}) : null;

export async function connect() {
  if (!auth) return false;
  return auth.init({pkceMethod:"S256", checkLoginIframe:false, redirectUri:window.location.origin + "/"});
}

export async function request<T>(path: string, options: RequestInit = {}, image=false): Promise<T> {
  if (!auth?.authenticated) throw new Error("Connectez-vous pour accéder aux données.");
  try { await auth.updateToken(30); } catch { auth.clearToken(); throw new Error("Votre session a expiré. Reconnectez-vous."); }
  if (!auth.token) throw new Error("Votre session a expiré.");
  const headers = new Headers(options.headers);
  headers.set("Authorization", "Bearer " + auth.token);
  if (options.body && typeof options.body === "string") headers.set("Content-Type", "application/json");
  const response = await fetch("/api/v1" + path, {...options, headers, cache:"no-store"});
  if (!response.ok) throw new Error(({401:"Session expirée.",403:"Accès refusé.",404:"Dossier introuvable.",
    409:"Le dossier a changé ou la transition est impossible. Actualisez puis réessayez.",
    422:"Les informations de la mission sont incomplètes ou invalides."} as Record<number,string>)[response.status]
    || "Le serveur n’a pas pu traiter la demande (" + response.status + ").");
  if (response.status === 204) return undefined as T;
  return (image ? await response.blob() : await response.json()) as T;
}
