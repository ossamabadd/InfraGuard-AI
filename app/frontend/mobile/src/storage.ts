import * as preview from "./storage.preview";
import type { Mission } from "./model";
export const loadMissions = preview.loadMissions;
export { loadFieldBook, saveFieldBook } from "./storage.preview";
export const saveMissions = (missions: Mission[], _files?: {id: string; content: string}[]) => preview.saveMissions(missions);
export function readDossierFile(_id: string): Promise<string> {
  throw Error("Le transfert automatique est disponible sur téléphone.");
}
