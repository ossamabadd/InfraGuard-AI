import { importDossier, type PortalTarget } from "./portalSync";
export async function sendDossier(target: PortalTarget, token: string, content: string, signal: AbortSignal) {
  const body = new FormData();
  body.append("dossier", new Blob([content], {type: "application/json"}), "dossier.json");
  return importDossier(target, token, body, signal);
}
