import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import { dossierExport } from "./dossierExport";
import { applyResult, runPortalQueue, type UpdateMission } from "./portalQueue";
import {
  portalApi, portalIssuer, portalLinkKey, portalTokens, sameTarget, sessionKey,
  type PortalLink, type PortalToken,
} from "./portalSync";
import { sendDossier } from "./sendDossier";
import { loadMissions, readDossierFile, saveMissions } from "./storage";

export const portalConfigured = !!(portalApi && portalIssuer && Platform.OS !== "web");
const options = {keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY};

// Serialize link changes, token rotation and the transition from a headless task
// to a mounted notebook. Never replace a freshly rotated credential on logout.
let pending = Promise.resolve();
export function withPortalLock<T>(action: () => Promise<T>) {
  const result = pending.then(action);
  pending = result.then(() => {}, () => {});
  return result;
}

async function readLink(key: string): Promise<PortalLink | undefined> {
  const raw = await SecureStore.getItemAsync(key);
  const saved: PortalLink | null = raw ? JSON.parse(raw) : null;
  if (saved?.api === portalApi && saved.issuer === portalIssuer && saved.subject && saved.site && saved.refresh) return saved;
}
export const loadLink = (key: string) => withPortalLock(() => readLink(key));
export const unlinkPortal = (id: string) => withPortalLock(() => SecureStore.deleteItemAsync(portalLinkKey(id)));
const writeLink = (key: string, link: PortalLink) => SecureStore.setItemAsync(key, JSON.stringify(link), options);
export const storeLink = (key: string, link: PortalLink) => withPortalLock(() => writeLink(key, link));

export function syncPortal(key: string, signal: AbortSignal, mounted?: {
  link: PortalLink;
  token?: PortalToken;
  onToken: (token: PortalToken | undefined) => void;
  onSending: (id: string) => void;
  update: UpdateMission;
}) {
  return withPortalLock(async () => {
    if (signal.aborted) return;
    const link = await readLink(key);
    if (!link || (mounted && !sameTarget(mounted.link, link))) return;
    let rows = await loadMissions();
    await runPortalQueue({
      rows, link, signal, token: mounted?.token,
      refresh: refresh_token => portalTokens({grant_type: "refresh_token", refresh_token}, signal),
      rotate: next => writeLink(key, next),
      onToken: mounted?.onToken ?? (() => {}),
      onSending: mounted?.onSending,
      prepare: async mission => (await dossierExport(mission)).content,
      read: readDossierFile,
      send: sendDossier,
      update: mounted?.update ?? (async (mission, patch, file) => {
        // No React state exists in a cold background launch.
        rows = applyResult(rows, mission, patch);
        await saveMissions(rows, file ? [{id: mission.id, content: file}] : []);
      }),
    });
  });
}

export async function syncSavedPortal(signal: AbortSignal) {
  if (!portalConfigured) return;
  const raw = await AsyncStorage.getItem(sessionKey);
  const id = raw && JSON.parse(raw)?.sessionId;
  if (typeof id === "string" && id) await syncPortal(portalLinkKey(id), signal);
}
