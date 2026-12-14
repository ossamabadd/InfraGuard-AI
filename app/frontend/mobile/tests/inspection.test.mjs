import test from "node:test";
import assert from "node:assert/strict";
import { complete, createMission, enqueue, restoreMissions } from "../src/model.ts";

const input = { title: "Support à inspecter", code: "SUP-01", zone: "Nord", kind: "footing" };

test("an empty notebook and a new unfilled inspection round trip", () => {
  assert.deepEqual(restoreMissions([]), []);
  const mission = createMission(input);
  assert.equal(mission.stage, "Affectée");
  assert.deepEqual(mission.kit.history, []);
  assert.ok(mission.controls.every((control) => !control.answer && !control.note && !control.photos.length));
  assert.deepEqual(restoreMissions(JSON.parse(JSON.stringify([mission])))[0].id, mission.id);
});

test("migration removes untouched examples and keeps user evidence as a local draft", () => {
  const sample = {
    ...createMission({ ...input, code: "FND-03" }),
    id: "025",
    stage: "Terminée localement",
    transfer: "En attente",
    submission: "025-r1",
    kit: { version: "2.1", history: [{ author: "Exemple", date: "01/01", note: "Exemple" }] },
  };
  for (const control of sample.controls) control.answer = "Conforme";
  sample.controls[1] = {
    ...sample.controls[1],
    answer: "Défaut",
    note: "Fissure oblique sur la face avant du massif.",
    photos: [{ id: "mock", file: null, width: 20, height: 10, marks: [], received: false }],
    position: { latitude: 1, longitude: 1, accuracy: 5, timestamp: 1, sample: true },
  };
  assert.deepEqual(restoreMissions([sample]), []);
  const realPhoto = { ...sample.controls[1].photos[0], id: "real", file: "field.png" };
  sample.controls[1].photos.push(realPhoto);
  sample.controls[1].note = "Observation saisie";
  const [draft] = restoreMissions([sample]);
  assert.equal(draft.stage, "En cours");
  assert.equal(draft.id, "local-025");
  assert.equal(draft.submission, undefined);
  assert.deepEqual(draft.kit.history, []);
  assert.deepEqual(draft.controls[1].photos, [realPhoto]);
  assert.equal(draft.controls[1].position, undefined);
  assert.equal(draft.controls[1].note, "Observation saisie");
  assert.deepEqual(restoreMissions([draft]), [draft]);
});

test("completion requires a prepared checklist and evidence for defects", () => {
  const mission = createMission(input);
  assert.strictEqual(enqueue(mission), mission);
  const defect = { ...mission.controls[0], answer: "Défaut", note: "Fissure" };
  assert.equal(complete(defect), false);
  const photos = [{ id: "real", file: "photo.png", width: 200, height: 100, marks: [], received: false }];
  assert.equal(complete({ ...defect, photos, note: " " }), false);
  mission.controls = [{ ...defect, photos }];
  const unprepared = { ...mission, prepared: false };
  assert.strictEqual(enqueue(unprepared), unprepared);
  const entry = enqueue(mission);
  assert.equal(entry.stage, "Terminée localement");
  assert.equal(entry.transfer, "En attente");
  assert.strictEqual(enqueue(entry), entry);
});
