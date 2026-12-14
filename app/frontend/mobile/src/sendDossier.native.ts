import { File, Paths } from "expo-file-system";
import { randomUUID } from "expo-crypto";
import { importDossier, type PortalTarget } from "./portalSync";

export async function sendDossier(target: PortalTarget, token: string, content: string, signal: AbortSignal) {
  const file = new File(Paths.cache, randomUUID() + ".json");
  try {
    await file.write(content);
    const body = new FormData();
    // Expo's fetch reads File.bytes(). A React Native {uri, name, type} object
    // fails multipart encoding before the request ever reaches the gateway.
    body.append("dossier", file);
    return await importDossier(target, token, body, signal);
  } finally {
    if (file.exists) file.delete();
  }
}
