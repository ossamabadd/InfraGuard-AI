import { manipulateAsync, SaveFormat } from "expo-image-manipulator";
import { photoUri, releaseUri } from "./media";
import { complete, type Answer, type Mission } from "./model";

export const maxDossierBytes = 8 * 1024 * 1024;
const answerCodes: Record<Answer, string> = {
  Conforme: "Conforme",
  Défaut: "Défaut",
  "Sans objet": "SansObjet",
};

export async function dossierExport(mission: Mission) {
  if (mission.stage !== "Terminée localement" || !mission.controls.every(complete)) {
    throw Error("Terminez l’inspection avant de l’exporter.");
  }
  let encodedBytes = 0;
  const controls = [];
  for (const control of mission.controls) {
    const photos = [];
    if (control.photos.length > 20) throw Error("Le fichier d’import accepte jusqu’à 20 photos par contrôle.");
    for (const photo of control.photos) {
      if (!photo.file) throw Error("Une photo est introuvable dans le carnet.");
      const uri = await photoUri(photo.file);
      try {
        const largest = Math.max(photo.width, photo.height);
        const resize = largest > 1400
          ? [{ resize: photo.width >= photo.height ? { width: 1400 } : { height: 1400 } }]
          : [];
        const image = await manipulateAsync(uri, resize, {
          base64: true,
          compress: 0.72,
          format: SaveFormat.JPEG,
        });
        if (!image.base64) throw Error("Impossible de préparer une photo du dossier.");
        encodedBytes += image.base64.length;
        if (encodedBytes >= maxDossierBytes) throw Error("Le dossier dépasse la limite d’import de 8 Mo.");
        if (photo.marks.length > 100) throw Error("Le fichier d’import accepte jusqu’à 100 repères par photo.");
        photos.push({ base64: image.base64, marks: photo.marks });
      } finally {
        releaseUri(uri);
      }
    }
    const { title, answer, note, position } = control;
    if (!answer) throw Error("Un résultat de contrôle manque dans le dossier.");
    controls.push({
      title, answer: answerCodes[answer], note, photos,
      position: position && {
        latitude: position.latitude, longitude: position.longitude,
        accuracy: position.accuracy, timestamp: position.timestamp,
      },
    });
  }
  const content = JSON.stringify({
    version: 1, sourceId: mission.id, title: mission.title, code: mission.code,
    zone: mission.zone, plannedDate: mission.plannedDate, controls,
  });
  if (new TextEncoder().encode(content).length > maxDossierBytes)
    throw Error("Le dossier dépasse 8 Mo. Réduisez le nombre ou la taille des photos.");
  return {name: `infraguard-${mission.id}.json`, content};
}
