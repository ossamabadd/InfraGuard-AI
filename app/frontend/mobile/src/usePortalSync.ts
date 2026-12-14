import { useEffect, useRef, useState } from "react";
import { deviceLogin } from "./deviceLogin";
import { type DeviceChallenge, portalApi, portalIssuer, portalJson, PortalError, sameAccount,
  portalLinkKey, targetOf, type PortalLink, type PortalToken } from "./portalSync";
import { applyResult, assignDestination } from "./portalQueue";
import { loadLink, portalConfigured, storeLink, syncPortal } from "./portalStore";
import { useAutoSync } from "./useAutoSync";
import type { Mission } from "./model";
import type { useNotebook } from "./useNotebook";

type Site = {id: string; name: string};
export { portalConfigured };

export function usePortalSync(sessionId: string | undefined, ready: boolean, change: ReturnType<typeof useNotebook>["change"]) {
  const key = sessionId && portalConfigured ? portalLinkKey(sessionId) : "";
  const [link, setLink] = useState<PortalLink>();
  const [issue, setIssue] = useState("");
  const [busy, setBusy] = useState(false);
  const [sending, setSending] = useState("");
  const [restoring, setRestoring] = useState(!!key);
  const [device, setDevice] = useState<DeviceChallenge>();
  const [choice, setChoice] = useState<{sites: Site[]; subject: string; token: PortalToken}>();
  const credential = useRef<PortalToken | undefined>(undefined);
  const login = useRef<AbortController | undefined>(undefined);
  const [needsLogin, setNeedsLogin] = useState(false);
  const target = link && targetOf(link);

  useEffect(() => {
    let live = true;
    if (key) void loadLink(key).then(saved => {
      if (live) setLink(saved);
    }).catch(() => { if (live) setIssue("Impossible de lire la liaison au portail."); })
      .finally(() => { if (live) setRestoring(false); });
    return () => { live = false; login.current?.abort(); credential.current = undefined; };
  }, [key]);

  const scope = ready && link && !needsLogin && !busy && !choice ? key + link.subject + link.site : "";
  const sync = useAutoSync("portal", scope, async signal => {
    if (!link) return;
    try {
      await syncPortal(key, signal, {
        link, token: credential.current,
        onToken: token => { if (!signal.aborted) credential.current = token; },
        onSending: setSending,
        update: async (mission, patch, content) => {
          const saved = await change(rows => applyResult(rows, mission, patch),
            content ? {id: mission.id, content} : undefined);
          if (!saved) throw Error("Stockage indisponible.");
        },
      });
    } catch (error) {
      if (signal.aborted) return;
      if (error instanceof PortalError && (error.status === 401 || error.message === "invalid_grant")) {
        credential.current = undefined;
        setNeedsLogin(true);
        setIssue("Session expirée. Reconnectez le même compte pour reprendre les envois.");
        return;
      }
      throw error;
    } finally { setSending(""); }
  });

  function cancel() {
    login.current?.abort();
    setBusy(false);
    setDevice(undefined);
    setChoice(undefined);
  }

  async function connect() {
    if (busy || !key || restoring) return;
    login.current?.abort();
    const controller = new AbortController();
    login.current = controller;
    setBusy(true); setIssue(""); setChoice(undefined);
    try {
      const token = await deviceLogin(controller.signal, setDevice, true);
      if (controller.signal.aborted) return;
      const init = {headers: {Authorization: "Bearer " + token.access}, signal: controller.signal};
      const [identity, sites] = await Promise.all([portalJson(portalApi + "/api/v1/session", init),
        portalJson(portalApi + "/api/v1/expo-dossiers/sites", init) as Promise<Site[]>]);
      if (controller.signal.aborted) return;
      if (!sites.length) throw Error("Aucun site autorisé pour ce compte.");
      if (!token.refresh || typeof identity.subject !== "string") throw Error("Session du portail incomplète.");
      setChoice({sites, subject: identity.subject, token});
    } catch (error) {
      if (!controller.signal.aborted) setIssue(error instanceof Error ? error.message : "Connexion impossible.");
    } finally {
      if (!controller.signal.aborted) { setBusy(false); setDevice(undefined); }
    }
  }
  async function selectSite(site: Site) {
    if (!choice?.token.refresh || !key || busy) return;
    setBusy(true);
    try {
      const next = {api: portalApi, issuer: portalIssuer, subject: choice.subject, site: site.id,
        siteName: site.name, refresh: choice.token.refresh};
      // Persist destinations first. A crash before linking must never send
      // unassigned work to a previously linked account or site.
      const saved = await change(rows => assignDestination(rows, next));
      if (!saved) throw Error("Impossible d’enregistrer la file sur cet appareil.");
      await storeLink(key, next);
      credential.current = choice.token;
      setLink(next); setNeedsLogin(false); setChoice(undefined); setIssue("");
    } catch (error) { setIssue(error instanceof Error ? error.message : "Liaison impossible."); }
    finally { setBusy(false); }
  }
  async function retry(mission: Mission) {
    if (link && sameAccount(mission.destination, link) && await change(rows => rows.map(m => m.id === mission.id
      && !m.portalReceipt ? {...m, uploadIssue: undefined, transfer: "En attente"} : m))) sync.wake();
  }
  return {...sync, target, siteName: link?.siteName, issue, busy, restoring, sending, device, choice, needsLogin, connect, selectSite, cancel, retry};
}
