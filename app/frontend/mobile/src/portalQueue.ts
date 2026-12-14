import type { Mission } from "./model";
import { PortalError, sameAccount, sameTarget, targetOf, type PortalLink, type PortalTarget, type PortalToken } from "./portalSync.ts";

export type UpdateMission = (mission: Mission, patch: Partial<Mission>, file?: string) => Promise<void>;

export function assignDestination(rows: Mission[], link: PortalLink) {
  return rows.map(m => m.stage === "Terminée localement" && !m.destination && !m.portalReceipt
    ? {...m, destination: targetOf(link), destinationName: link.siteName} : m);
}

export function applyResult(rows: Mission[], source: Mission, patch: Partial<Mission>) {
  return rows.map(m => m.id === source.id && source.destination && sameTarget(m.destination, source.destination)
    && !m.portalReceipt && m.submission === source.submission ? {...m, ...patch} : m);
}

export function pendingFor(rows: Mission[], link: PortalTarget) {
  return rows.filter(m => m.stage === "Terminée localement" && sameAccount(m.destination, link) &&
    !m.portalReceipt && !m.uploadIssue);
}

const refusals: Record<number, string> = {
  400: "Le portail ne reconnaît pas ce dossier.",
  403: "Vérifiez votre habilitation au site.",
  409: "Une autre version de ce dossier existe déjà sur le portail.",
  413: "Le dossier dépasse la limite de 8 Mo.",
  415: "Une photo n’est pas au format JPEG ou PNG.",
  422: "Le portail a refusé le contenu de ce dossier.",
};

/** Both foreground and scheduled uploads replay the exact bytes saved before the first attempt. */
export async function runPortalQueue(input: {
  rows: Mission[];
  link: PortalLink;
  signal: AbortSignal;
  token?: PortalToken;
  refresh: (refreshToken: string) => Promise<PortalToken>;
  rotate: (link: PortalLink) => Promise<void>;
  onToken: (token: PortalToken | undefined) => void;
  onSending?: (id: string) => void;
  prepare: (mission: Mission) => Promise<string>;
  read: (id: string) => Promise<string>;
  send: (target: PortalTarget, access: string, content: string, signal: AbortSignal) => Promise<string>;
  update: UpdateMission;
}) {
  const {signal, update} = input;
  let {link, token} = input;
  async function access() {
    if (!token || token.expires <= Date.now()) {
      const next = await input.refresh(link.refresh);
      if (next.refresh && next.refresh !== link.refresh) {
        link = {...link, refresh: next.refresh};
        await input.rotate(link);
      }
      token = next;
      input.onToken(token);
    }
    return token.access;
  }

  for (const mission of pendingFor(input.rows, link)) {
    if (signal.aborted) return;
    input.onSending?.(mission.id);
    const destination = mission.destination!;
    let content: string;
    try {
      content = mission.dossierFile ? await input.read(mission.id) : await input.prepare(mission);
    } catch (error) {
      if (signal.aborted) return;
      await update(mission, {transfer: "En échec",
        uploadIssue: error instanceof Error ? error.message : "Dossier indisponible sur cet appareil."});
      continue;
    }
    if (signal.aborted) return;
    if (!mission.dossierFile) await update(mission, {dossierFile: true}, content);
    for (let attempt = 0; attempt < 2; attempt++) {
      if (signal.aborted) return;
      const bearer = await access();
      if (signal.aborted) return;
      let receipt: string;
      try {
        receipt = await input.send(destination, bearer, content, signal);
      } catch (error) {
        if (signal.aborted) return;
        if (!(error instanceof PortalError)) throw error;
        if (error.status === 401 && attempt === 0) {
          token = undefined;
          input.onToken(undefined);
          continue;
        }
        const problem = refusals[error.status];
        if (!problem) throw error;
        await update(mission, {uploadIssue: problem, transfer: "En échec"});
        break;
      }
      if (signal.aborted) return;
      await update(mission, {portalReceipt: receipt, syncedAt: Date.now(), uploadIssue: undefined, transfer: "Synchronisé"});
      break;
    }
  }
}
