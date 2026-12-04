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
};
export type PastInspection = { date: string; author: string; note: string };
export const site = "Centrale solaire Atlas";
const originalDates: Record<string, string> = {
  "023": "2026-11-15",
  "024": "2026-11-16",
  "025": "2026-11-18",
};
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
const footingHistory = [
  {
    date: "05 novembre 2026",
    short: "05 NOV.",
    author: "Salma El Idrissi",
    note: "Contrôles conformes. Aucune intervention demandée.",
  },
  {
    date: "22 octobre 2026",
    short: "22 OCT.",
    author: "Yassine Amrani",
    note: "Dépoussiérage des repères effectué lors de la visite.",
  },
  {
    date: "08 octobre 2026",
    short: "08 OCT.",
    author: "Salma El Idrissi",
    note: "Équipement accessible et en bon état apparent.",
  },
];
export function fieldKit(kind: Kind): NonNullable<Mission["kit"]> {
  const notes = {
    frame: [
      "Assemblages contrôlés, fixations en place.",
      "Aucune déformation visible des traverses.",
      "Protection de surface vérifiée.",
    ],
    cabinet: [
      "Étiquetage vérifié et porte en bon état.",
      "Fixations et joints contrôlés.",
    ],
  };
  const history =
    kind === "footing"
      ? footingHistory
      : notes[kind].map((note, i) => ({ ...footingHistory[i], note }));
  return { version: "2.1", history: history.slice(0, 3) };
}
function samplePhoto(id: string, marks: Mark[]): Photo {
  return { id, file: null, width: 1672, height: 941, marks, received: false };
}
const samplePosition: Position = {
  latitude: 30.99,
  longitude: -6.86,
  accuracy: 5,
  timestamp: Date.UTC(2026, 10, 18, 10),
  sample: true,
};
function makeMission(
  id: string,
  code: string,
  title: string,
  zone: string,
  kind: Kind,
  time: string,
  stage: Stage,
  transfer: Transfer,
): Mission {
  const controls = prompts[kind].map(([title, prompt], i): Control => ({
    title,
    prompt,
    note: "",
    photos: [],
    answer:
      stage === "Affectée" || (stage === "En cours" && i > 0)
        ? undefined
        : "Conforme",
  }));
  return {
    id,
    code,
    title,
    zone,
    kind,
    time,
    plannedDate: originalDates[id] ?? "2026-11-19",
    stage,
    transfer,
    controls,
    revision: 1,
    prepared: id !== "028",
    kit: id !== "028" ? fieldKit(kind) : undefined,
  };
}
export function initialMissions(): Mission[] {
  const queued = makeMission(
    "025",
    "FND-03",
    "Massif nord",
    "Zone A · Rangée 03",
    "footing",
    "18 nov.",
    "Terminée localement",
    "En attente",
  );
  queued.controls[1] = {
    ...queued.controls[1],
    answer: "Défaut",
    note: "Fissure oblique sur la face avant du massif.",
    photos: [samplePhoto("025-1-sample", [{ x: 0.58, y: 0.68 }])],
    position: samplePosition,
  };
  queued.submission = "025-r1";
  return [
    makeMission(
      "026",
      "FND-04",
      "Massif de fondation",
      "Zone A · Rangée 04",
      "footing",
      "08:30",
      "En cours",
      "À jour",
    ),
    makeMission(
      "027",
      "STR-12",
      "Structure porteuse",
      "Zone B · Rangée 12",
      "frame",
      "10:15",
      "Affectée",
      "À jour",
    ),
    makeMission(
      "028",
      "CBT-03",
      "Coffret de jonction",
      "Zone C · Poste 03",
      "cabinet",
      "14:00",
      "Affectée",
      "À jour",
    ),
    makeMission(
      "024",
      "FND-02",
      "Fondation ouest",
      "Zone A · Rangée 02",
      "footing",
      "16 nov.",
      "À corriger",
      "Synchronisé",
    ),
    makeMission(
      "023",
      "STR-08",
      "Support de modules",
      "Zone B · Rangée 08",
      "frame",
      "15 nov.",
      "Approuvée",
      "Synchronisé",
    ),
    queued,
  ];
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

// Preserve observations from the original single-photo walkthrough.
export function restoreMissions(raw: unknown): Mission[] {
  if (!Array.isArray(raw) || !raw.length) throw Error("Carnet illisible");
  const ids = new Set<string>();
  return raw.map((m) => {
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
    const controls = m.controls.map(
      (
        c: Control & { photo?: boolean; marks?: Mark[]; gps?: boolean },
        i: number,
      ) => {
        if (typeof c.title !== "string" || typeof c.note !== "string")
          throw Error("Contrôle illisible");
        return {
          title: c.title,
          prompt: c.prompt,
          answer: c.answer,
          note: c.note,
          photos:
            c.photos ??
            (c.photo
              ? [
                  {
                    ...samplePhoto(m.id + "-" + i + "-sample", c.marks ?? []),
                    received: m.transfer === "Synchronisé",
                  },
                ]
              : []),
          position: c.position ?? (c.gps ? samplePosition : undefined),
        };
      },
    );
    return {
      ...m,
      controls,
      plannedDate: m.plannedDate ?? originalDates[m.id] ?? "2026-11-19",
      kit: m.prepared ? (m.kit ?? fieldKit(m.kind)) : undefined,
      transfer: m.transfer === "En transfert" ? "En échec" : m.transfer,
      submission:
        m.submission ??
        (m.stage === "Terminée localement"
          ? m.id + "-r" + m.revision
          : undefined),
    };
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
// One checkpoint per media receipt. Only a subsequent dossier receipt closes the outbox entry.
export function acknowledgeDemoStep(m: Mission): Mission {
  if (
    m.stage !== "Terminée localement" ||
    m.transfer !== "En transfert" ||
    !m.submission
  )
    return m;
  const next = m.controls
    .flatMap((c) => c.photos)
    .find((photo) => !photo.received);
  if (!next)
    return {
      ...m,
      stage: "En validation",
      transfer: "Synchronisé",
      revision: m.revision + 1,
    };
  return {
    ...m,
    controls: m.controls.map((c) => ({
      ...c,
      photos: c.photos.map((photo) =>
        photo.id === next.id ? { ...photo, received: true } : photo,
      ),
    })),
  };
}
