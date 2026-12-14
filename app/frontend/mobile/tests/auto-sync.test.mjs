import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate as tick } from "node:timers/promises";
import { createAutoSync } from "../src/autoSync.ts";
import { importDossier, PortalError, sameTarget } from "../src/portalSync.ts";

test("queued work waits for coverage and repeated wakeups never overlap", async () => {
  let calls = 0, release;
  const worker = createAutoSync(async () => {
    calls++;
    if (calls === 1) await new Promise(resolve => { release = resolve; });
  });
  worker.wake();
  assert.equal(calls, 0);
  worker.setAvailable(true);
  worker.wake();
  worker.wake();
  assert.equal(calls, 1);
  release();
  await tick();
  assert.equal(calls, 2);
  worker.dispose();
  worker.wake();
  assert.equal(calls, 2);
});

test("regaining coverage retries interrupted work and a reachable API retries without another network event", async t => {
  t.mock.timers.enable({apis: ["setTimeout"]});
  let calls = 0, first;
  const worker = createAutoSync(async signal => {
    calls++;
    if (calls === 1) {
      first = signal;
      await new Promise((_, reject) => signal.addEventListener("abort", () => reject(Error("offline"))));
    }
    if (calls === 2) throw Error("API unavailable");
  });
  worker.setAvailable(true);
  worker.setAvailable(false);
  assert.equal(first.aborted, true);
  worker.setAvailable(true);
  await tick();
  assert.equal(calls, 2);
  t.mock.timers.tick(5000);
  await tick();
  assert.equal(calls, 3);
  worker.dispose();
});

test("a lost import receipt replays the same file to the original site and accepts the existing server copy", async t => {
  const target = {api:"https://api.example", issuer:"https://id.example/realms/field", subject:"inspector1", site:"site1"};
  const id = "40d6af2f-e24a-429f-a146-6da1e43279eb";
  const accepted = new Map();
  const body = new FormData();
  body.append("dossier", new Blob(['{"sourceId":"report1"}']), "report.json");
  const signal = new AbortController().signal;
  t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(init.headers.Authorization, "Bearer test");
    assert.equal(init.method, "POST");
    const key = url + await init.body.get("dossier").text();
    if (!accepted.has(key)) { accepted.set(key, id); throw Error("receipt lost"); }
    return Response.json({id: accepted.get(key), created: false});
  });
  await assert.rejects(importDossier(target, "test", body, signal), /receipt lost/);
  assert.equal(await importDossier(target, "test", body, signal), id);
  assert.equal(accepted.size, 1);
  for (const field of Object.keys(target)) assert.equal(sameTarget({...target, [field]:"other"}, target), false);
  t.mock.method(globalThis, "fetch", async () => Response.json({created:true}));
  await assert.rejects(importDossier(target, "test", body, signal), /non confirmée/);
  t.mock.method(globalThis, "fetch", async () => new Response(null, {status:403}));
  await assert.rejects(importDossier(target, "test", body, signal), error => error instanceof PortalError && error.status === 403);
});
