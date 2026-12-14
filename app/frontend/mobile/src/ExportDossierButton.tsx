import React, { useRef, useState } from "react";
import { View } from "react-native";
import { dossierExport } from "./dossierExport";
import { readDossierFile } from "./storage";
import type { Mission } from "./model";
import { saveDossierFile } from "./saveDossierFile";
import { Button, Info, s } from "./ui";

export function ExportDossierButton({ mission }: { mission: Mission }) {
  const exporting = useRef(false);
  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState("");
  async function exportFile() {
    if (exporting.current) return;
    exporting.current = true;
    setBusy(true);
    setIssue("");
    try {
      const file = mission.dossierFile
        ? {name: `infraguard-${mission.id}.json`, content: await readDossierFile(mission.id)}
        : await dossierExport(mission);
      await saveDossierFile(file);
    } catch (error) {
      setIssue(error instanceof Error ? error.message : "Impossible d’exporter le dossier.");
    } finally {
      exporting.current = false;
      setBusy(false);
    }
  }

  return (
    <View style={s.section}>
      <Button secondary icon="upload" disabled={busy}
        label={busy ? "Préparation du fichier…" : "Exporter pour le portail"}
        action={() => void exportFile()} />
      {!!issue && <Info text={issue} icon="alert" />}
    </View>
  );
}
