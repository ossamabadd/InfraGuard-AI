import { Directory, File, Paths } from "expo-file-system";
import { randomUUID } from "expo-crypto";
import { isAvailableAsync, shareAsync } from "expo-sharing";
import { maxDossierBytes } from "./dossierExport";

export async function saveDossierFile({ name, content }: { name: string; content: string }) {
  if (!(await isAvailableAsync())) throw Error("Le partage de fichiers est indisponible sur cet appareil.");
  const folder = new Directory(Paths.cache, "dossier-export-" + randomUUID());
  folder.create();
  try {
    const file = new File(folder, name);
    await file.write(content);
    if (file.size > maxDossierBytes) throw Error("Le dossier dépasse la limite d’import de 8 Mo.");
    await shareAsync(file.uri, { mimeType: "application/json", UTI: "public.json" });
  } finally {
    if (folder.exists) folder.delete();
  }
}
