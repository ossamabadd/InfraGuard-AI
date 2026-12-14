import type { PortalTarget } from "./portalSync";
export type Kind = "footing" | "frame" | "cabinet";
export type Answer = "Conforme" | "Défaut" | "Sans objet";
export type Stage =
  | "Affectée"
  | "En cours"
  | "Terminée localement"
  | "En validation"
  | "À corriger"
  | "Approuvée";
export type Transfer =
  | "À jour"
  | "En attente"
  | "En transfert"
  | "Synchronisé"
  | "En conflit"
  | "En échec";
export type Mark = { x: number; y: number };
export type Photo = {
  id: string;
  file: string | null;
  width: number;
  height: number;
  marks: Mark[];
  received: boolean;
};
export type Position = {
  latitude: number;
  longitude: number;
  accuracy: number | null;
  timestamp: number;
  sample?: boolean;
};
export type Control = {
  title: string;
  prompt: string;
  answer?: Answer;
  note: string;
  photos: Photo[];
  position?: Position;
};
export type Mission = {
  id: string;
  code: string;
  title: string;
  zone: string;
  kind: Kind;
  time: string;
  plannedDate: string;
  stage: Stage;
  transfer: Transfer;
  controls: Control[];
  revision: number;
  prepared: boolean;
  kit?: { version: string; history: PastInspection[] };
  submission?: string;
  dossierFile?: boolean;
  destination?: PortalTarget;
  portalReceipt?: string;
  syncedAt?: number;
  destinationName?: string;
  uploadIssue?: string;
};
export type PastInspection = { date: string; author: string; note: string };
const prompts: Record<Kind, [string, string][]> = {
  footing: [
    [
      "Ancrage du support",
      "Vérifier la présence et le serrage apparent des boulons.",
    ],
    [
      "Surface du béton",
      "Rechercher les fissures et les éclats sur les faces visibles.",
    ],
    [
      "Assise du massif",
      "Vérifier la stabilité du sol autour de la fondation.",
    ],
    [
      "Évacuation des eaux",
      "Contrôler les traces de stagnation au pied du massif.",
    ],
  ],
  frame: [
    ["Assemblages", "Examiner les fixations entre le cadre et les traverses."],
    [
      "État des profilés",
      "Rechercher les déformations visibles sur les montants.",
    ],
    [
      "Protection de surface",
      "Repérer les zones de corrosion ou de métal exposé.",
    ],
  ],
  cabinet: [
    ["Enveloppe extérieure", "Vérifier l’état de la porte et des joints."],
    ["Identification", "Vérifier la lisibilité des repères et des étiquettes."],
    ["Fixations du coffret", "Examiner les attaches et les appuis visibles."],
  ],
};
export const equipmentTypes: Record<Kind, string> = {
  footing: "Fondation",
  frame: "Structure",
  cabinet: "Coffret",
};

export function fieldKit(): NonNullable<Mission["kit"]> {
  return { version: "2.1", history: [] };
}

export function createMission(
  input: Pick<Mission, "title" | "code" | "zone" | "kind">,
  now = new Date(),
): Mission {
  return {
    ...input,
    id: now.getTime().toString(36) + "-" + Math.random().toString(36).slice(2, 8),
    time: now.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }),
    plannedDate: [now.getFullYear(), now.getMonth() + 1, now.getDate()]
      .map((part) => String(part).padStart(2, "0"))
      .join("-"),
    stage: "Affectée",
    transfer: "À jour",
    controls: prompts[input.kind].map(([title, prompt]) => ({ title, prompt, note: "", photos: [] })),
    revision: 1,
    prepared: true,
    kit: fieldKit(),
  };
}

const retiredDemoCodes: Record<string, string> = {
  "023": "STR-08",
  "024": "FND-02",
  "025": "FND-03",
  "026": "FND-04",
  "027": "STR-12",
  "028": "CBT-03",
};

function removeDemoData(mission: Mission): Mission[] {
  if (retiredDemoCodes[mission.id] !== mission.code) return [mission];

  let edited = false;
  const controls = mission.controls.map((control, index): Control => {
    const originalAnswer =
      mission.id === "025" && index === 1 ? "Défaut" :
      mission.id === "023" || mission.id === "024" || mission.id === "025" ||
      (mission.id === "026" && index === 0) ? "Conforme" : undefined;
    const note = mission.id === "025" && index === 1 &&
      control.note === "Fissure oblique sur la face avant du massif." ? "" : control.note;
    const photos = control.photos.map((photo) => ({ ...photo, received: false }));
    const hasEvidence = Boolean(note.trim() || photos.length || control.position);
    const answerChanged = Boolean(control.answer && control.answer !== originalAnswer);
    edited ||= hasEvidence || answerChanged;
    return {
      ...control,
      note,
      photos,
      answer: hasEvidence || answerChanged ? control.answer : undefined,
    };
  });

  if (!edited) return [];
  return [{
    ...mission,
    // Mark the migration so later opens keep user edits exactly as saved.
    id: "local-" + mission.id,
    controls,
    kit: fieldKit(),
    prepared: true,
    stage: "En cours",
    transfer: "À jour",
    submission: undefined,
  }];
}

export function complete(c: Control) {
  return (
    !!c.answer &&
    (c.answer !== "Défaut" || (!!c.note.trim() && c.photos.length > 0))
  );
}
export function count(m: Mission) {
  return m.controls.filter(complete).length;
}
export function editable(m: Mission) {
  return m.stage === "Affectée" || m.stage === "En cours";
}

// Migrate saved inspections without restoring example-only attachments.
export function restoreMissions(raw: unknown): Mission[] {
  if (!Array.isArray(raw)) throw Error("Carnet illisible");
  const ids = new Set<string>();
  return raw.flatMap((m) => {
    if (
      !m ||
      typeof m.id !== "string" ||
      ids.has(m.id) ||
      !Object.hasOwn(prompts, m.kind) ||
      !Array.isArray(m.controls) ||
      !m.controls.length
    ) {
      throw Error("Mission illisible");
    }
    ids.add(m.id);
    const controls = m.controls.map((c: Control) => {
      if (typeof c.title !== "string" || typeof c.note !== "string")
        throw Error("Contrôle illisible");
      return {
        title: c.title,
        prompt: c.prompt,
        answer: c.answer,
        note: c.note,
        photos: (c.photos ?? []).filter((photo) => photo.file),
        position: c.position?.sample ? undefined : c.position,
      };
    });
    return removeDemoData({
      ...m,
      controls,
      kit: m.prepared ? (m.kit ?? fieldKit()) : undefined,
      transfer: m.transfer === "En transfert" ? "En attente" : m.transfer,
      submission:
        m.submission ??
        (m.stage === "Terminée localement"
          ? m.id + "-r" + m.revision
          : undefined),
    });
  });
}
export function enqueue(m: Mission): Mission {
  if (!editable(m) || !m.prepared || !m.controls.every(complete)) return m;
  return {
    ...m,
    stage: "Terminée localement",
    transfer: "En attente",
    submission: m.id + "-r" + m.revision,
  };
}
