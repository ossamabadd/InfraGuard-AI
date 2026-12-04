import { chromium } from "playwright-core";
import { mkdir } from "node:fs/promises";

async function inspect(page) {
  page.setDefaultTimeout(7000);
  const button = (name) =>
    page.getByRole("button", { name, exact: typeof name === "string" });
  const tap = (name) => button(name).click();
  const heading = (name) =>
    page.getByRole("heading", { name, exact: true }).waitFor();
  const tab = (name) => page.getByRole("tab", { name }).click();
  const check = (condition, message) => {
    if (!condition) throw Error(message);
  };
  const ctx = page.context();
  const errors = [];
  page.on("pageerror", (err) => errors.push(String(err)));
  await page.setViewportSize({ width: 390, height: 844 });
  await heading("Mes missions");
  await tap("Profil de Salma");
  await tap("Réinitialiser la démo");
  await tap("Recommencer la démo");
  await heading("Mes missions");
  await page.screenshot({ path: ".review/screens/field-missions.png" });

  await tap(/Coffret de jonction/);
  check(
    await page.getByText("Préparez le kit", { exact: false }).count(),
    "Unprepared kit exposes history",
  );
  await tap("Préparer la mission");
  await tap("Enregistrer le kit hors ligne");
  await tap("Retour à la mission");
  await tap(/05 novembre 2026/);
  await heading("Inspection archivée");
  await tab("Missions");

  await tap("Reprendre la mission");
  await tap("Ouvrir la checklist");
  await tap(/Surface du béton/);
  await tap("Défaut");
  await page
    .getByRole("textbox", { name: "Observation" })
    .fill("Fissure en diagonale, face avant.");
  await tap("Retour aux contrôles");
  await tap("Vérifier le dossier");
  check(
    await button("Terminer et préparer l’envoi").isDisabled(),
    "Incomplete submission",
  );
  await tap("Retour");
  await tap(/Surface du béton/);
  await tap("Ajouter une photo");
  const chooser = page.waitForEvent("filechooser");
  await tap("Choisir dans la galerie");
  await (await chooser).setFiles("assets/sample-footing.png");
  await heading("Photo du terrain");
  await button("Marquer un point sur la photo").click({
    position: { x: 100, y: 80 },
  });
  await button("Annuler le dernier repère").waitFor();
  const ring = page.locator('svg circle[stroke="#ff6529"]');
  check(
    Math.abs(Number(await ring.getAttribute("cx")) - 100) < 2,
    "Annotation horizontal position",
  );
  check(
    Math.abs(Number(await ring.getAttribute("cy")) - 80) < 2,
    "Annotation vertical position",
  );
  await tap("Utiliser la photo d’exemple");
  await tap("Photo 1");
  await page.screenshot({ path: ".review/screens/field-evidence.png" });
  await tap("Retour au contrôle");

  await ctx.grantPermissions(["geolocation"], {
    origin: new URL(page.url()).origin,
  });
  await ctx.setGeolocation({ latitude: 31.04, longitude: -6.88, accuracy: 7 });
  await tap("Relever ma position");
  await page.getByText(/31,04000°.*± 7 m/).waitFor();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await ctx.setOffline(true);
  try {
    await page.reload();
    await heading("Mes missions");
    await tap("Reprendre la mission");
    await tap("Ouvrir la checklist");
    await tap(/Surface du béton/);
    await page.getByText(/31,04000°.*± 7 m/).waitFor();
    check(
      (await page
        .getByRole("textbox", { name: "Observation" })
        .inputValue()) === "Fissure en diagonale, face avant.",
      "Lost observation",
    );
    await tap("Revoir et annoter");
    await heading("Photo du terrain");
    await button("Annuler le dernier repère").waitFor();
    check(
      (await page.locator('img[src^="blob:"]').count()) > 0,
      "Offline imported photo unavailable",
    );
    await tap("Retour au contrôle");
    await tap("Retour aux contrôles");
    for (const name of [/Assise du massif/, /Évacuation des eaux/]) {
      await tap(name);
      await tap("Conforme");
      await tap("Retour aux contrôles");
    }
    await tap("Vérifier le dossier");
    await tap("Terminer et préparer l’envoi");
    await heading("Terminée localement");
    await tap("Ouvrir les envois");
    check(
      await button("Simuler la réception").isDisabled(),
      "Offline receipt enabled",
    );
  } finally {
    await ctx.setOffline(false);
  }
  await tap("En ligne");
  await button("Simuler un conflit").first().click();
  await heading("Conflit de versions");
  await tap("Conserver mon relevé et réessayer");
  await tap("Simuler la réception");
  await page.getByText("1 / 2", { exact: true }).waitFor();
  await button("Simuler une interruption").first().click();
  await page.reload();
  await tab(/Envois/);
  await page.getByText("1 / 2", { exact: true }).waitFor();
  await tap("En ligne");
  await tap("Reprendre le transfert");
  await page.getByText("Aucun dossier en attente.", { exact: false }).waitFor();
  await tap(/Massif de fondation.*En validation/);
  await tap("Consulter le dossier");
  await page.getByText("Photo 1 · 1 repère(s)").waitFor();
  check(
    !(await button("Modifier le contrôle").count()),
    "Submitted dossier editable",
  );
  await tab("Dossiers");
  await page
    .getByRole("textbox", { name: "Rechercher un dossier" })
    .fill("STR-08");
  await tap("Approuvée");
  await tap(/Support de modules/);
  await tap("Consulter le dossier");
  check(
    !(await button("Modifier le contrôle").count()),
    "Approved dossier editable",
  );
  await tab("Missions");
  await tap(/Fondation ouest/);
  await tap("Rouvrir pour correction");
  await heading("Contrôles terrain");
  await tab("Missions");
  await page.setViewportSize({ width: 320, height: 700 });
  check(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
    "Horizontal overflow",
  );
  check(!errors.length, errors.join("\n"));
  return "Passed preparation, validation, gallery, annotations, GPS, offline reload, outbox recovery, conflict, receipt, corrections, search and narrow layout.";
}

// A fresh browser context keeps the inspector's existing notebook separate from the fixture.
await mkdir(".review/screens", { recursive: true });
const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || "chrome",
});
try {
  const page = await browser.newPage();
  await page.goto(process.argv[2] || "http://localhost:8177");
  console.log(await inspect(page));
} finally {
  await browser.close();
}
