import { maxDossierBytes } from "./dossierExport";

export async function saveDossierFile({ name, content }: { name: string; content: string }) {
  const blob = new Blob([content], { type: "application/json" });
  if (blob.size > maxDossierBytes) throw Error("Le dossier dépasse la limite d’import de 8 Mo.");
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
