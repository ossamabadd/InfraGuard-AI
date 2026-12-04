import test from "node:test";
import assert from "node:assert/strict";
import {
  acknowledgeDemoStep,
  complete,
  enqueue,
  initialMissions,
  restoreMissions,
} from "../src/model.ts";

test("existing photo marks, location and unsent observations survive the single-photo migration", () => {
  const m = initialMissions().find((m) => m.id === "025");
  const marks = [{ x: 0.2, y: 0.7 }];
  m.controls[1] = {
    title: "Surface",
    prompt: "Vérifier",
    note: "Fissure",
    answer: "Défaut",
    photo: true,
    gps: true,
    marks,
  };
  delete m.kit;
  delete m.submission;
  const [restored] = restoreMissions([m]);
  assert.deepEqual(restored.controls[1].photos[0].marks, marks);
  assert.equal(restored.controls[1].position.sample, true);
  assert.equal(restored.controls[1].note, "Fissure");
  assert.equal(restored.kit.history.length, 3);
  assert.ok(restored.submission);
  assert.deepEqual(restoreMissions([restored]), [restored]);
});

test("submission requires a prepared mission, a response, and a description and photo for defects", () => {
  const m = initialMissions()[0];
  assert.strictEqual(enqueue(m), m);
  const defect = {
    ...m.controls[1],
    answer: "Défaut",
    note: "Fissure",
    photos: [],
  };
  assert.equal(complete(defect), false);
  const photos = initialMissions().at(-1).controls[1].photos;
  assert.equal(complete({ ...defect, photos, note: " " }), false);
  m.controls = [{ ...defect, photos }];
  const unprepared = { ...m, prepared: false };
  assert.strictEqual(enqueue(unprepared), unprepared);
  const entry = enqueue(m);
  assert.equal(entry.stage, "Terminée localement");
  assert.equal(entry.transfer, "En attente");
  assert.strictEqual(enqueue(entry), entry);
});

test("interruption preserves photo receipts and operation identity across restart", () => {
  let m = initialMissions().at(-1);
  m.controls[1].photos.push({ ...m.controls[1].photos[0], id: "second" });
  m = acknowledgeDemoStep({ ...m, transfer: "En transfert" });
  assert.deepEqual(
    m.controls[1].photos.map((p) => p.received),
    [true, false],
  );
  const [recovered] = restoreMissions(JSON.parse(JSON.stringify([m])));
  assert.equal(recovered.transfer, "En échec");
  assert.strictEqual(acknowledgeDemoStep(recovered), recovered);
  m = acknowledgeDemoStep({ ...recovered, transfer: "En transfert" });
  assert.equal(m.stage, "Terminée localement");
  assert.deepEqual(
    m.controls[1].photos.map((p) => p.received),
    [true, true],
  );
  const receipt = acknowledgeDemoStep(m);
  assert.equal(receipt.stage, "En validation");
  assert.equal(receipt.submission, recovered.submission);
  assert.equal(receipt.revision, recovered.revision + 1);
  assert.strictEqual(acknowledgeDemoStep(receipt), receipt);
});

test("late receipts cannot mutate a conflicting or approved inspection", () => {
  const pending = initialMissions().at(-1);
  const conflict = { ...pending, transfer: "En conflit" };
  assert.strictEqual(acknowledgeDemoStep(conflict), conflict);
  const approved = initialMissions().find((m) => m.stage === "Approuvée");
  assert.strictEqual(acknowledgeDemoStep(approved), approved);
  assert.strictEqual(enqueue(approved), approved);
});
