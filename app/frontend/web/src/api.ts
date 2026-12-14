import Keycloak from "keycloak-js";

const { VITE_KEYCLOAK_URL: url, VITE_KEYCLOAK_REALM: realm, VITE_KEYCLOAK_CLIENT_ID: clientId } = import.meta.env;
export const auth = url && realm && clientId ? new Keycloak({url, realm, clientId}) : null;

export type SiteMember={id:string;siteId:string;displayName?:string};
export function memberLabel(member:SiteMember){
  if(member.id===auth?.subject)return "Moi · "+(auth.tokenParsed?.preferred_username??member.displayName??member.id);
  return member.displayName?member.displayName+" · "+member.id.slice(0,8):member.id;
}

export async function connect() {
  if (!auth) return false;
  return auth.init({pkceMethod:"S256", checkLoginIframe:false, redirectUri:window.location.origin + "/"});
}

export class ApiError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

/** Don't split a tour or omit older active work at a fixed page boundary. */
export async function requestPages<T extends {id:string}>(path:"/missions"|"/work",signal?:AbortSignal) {
  const rows=new Map<string,T>();
  for(let offset=0;;offset+=100){
    const page=await request<T[]>(path+"?limit=100&offset="+offset,{signal});
    signal?.throwIfAborted();
    const before=rows.size;
    for(const row of page)rows.set(row.id,row);
    if(page.length<100)return [...rows.values()];
    if(rows.size===before)throw Error("Liste incomplète. Actualisez pour réessayer.");
  }
}

export async function request<T>(path: string, options: RequestInit = {}, image=false): Promise<T> {
  if (!auth?.authenticated) throw new Error("Connectez-vous pour accéder aux données.");
  if (!navigator.onLine) throw new Error("Le portail est hors connexion.");
  try { await auth.updateToken(30); } catch {
    if (auth.authenticated) throw new Error("Le service d’identité est momentanément indisponible.");
    throw new Error("Votre session a expiré. Reconnectez-vous.");
  }
  if (!auth.token) throw new Error("Votre session a expiré.");
  const headers = new Headers(options.headers);
  headers.set("Authorization", "Bearer " + auth.token);
  if (options.body && typeof options.body === "string") headers.set("Content-Type", "application/json");
  const response = await fetch("/api/v1" + path, {...options, headers, cache:"no-store"});
  if (!response.ok) throw new ApiError(response.status, ({401:"Session expirée.",403:"Accès refusé.",404:"Dossier introuvable.",
    409:"Le dossier a changé ou la transition est impossible. Actualisez puis réessayez.",
    422:"Les informations de la mission sont incomplètes ou invalides."} as Record<number,string>)[response.status]
    || "Le serveur n’a pas pu traiter la demande (" + response.status + ").");
  if (response.status === 204) return undefined as T;
  return (image ? await response.blob() : await response.json()) as T;
}
