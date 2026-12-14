import test from "node:test";
import assert from "node:assert/strict";
import { setImmediate as tick } from "node:timers/promises";
import { createAutoSync, watchConnection, connectionOf } from "../src/autoSync.ts";
import { PortalError, targetOf, withDeadline } from "../src/portalSync.ts";
import { assignDestination, applyResult, runPortalQueue } from "../src/portalQueue.ts";
import { createFieldApi } from "../src/fieldApi.ts";
import { SyncHttpError } from "../src/remoteOutbox.ts";

const wifi = {type:"WIFI",isConnected:true,isInternetReachable:true};
const cell = {...wifi,type:"CELLULAR"};
const down = {type:"NONE",isConnected:false,isInternetReachable:false};
const link = {api:"https://api.example",issuer:"https://identity.example/realm",
  site:"north",siteName:"North",subject:"inspector",refresh:"refresh"};
const target = targetOf(link);
const entry = id => ({id,stage:"Terminée localement",destination:target,dossierFile:true,submission:id+"-r1"});
const valid = {access:"access",expires:Date.now()+3_600_000};
function fixture(rows) {
  const record = {rows, events:[]};
  const controller = new AbortController();
  const queue = {
    rows, link, signal:controller.signal, token:valid, onToken:()=>{},
    refresh:async()=>valid, rotate:async()=>{}, prepare:async m=>"content:"+m.id, read:async id=>"content:"+id,
    send:async (target, token, body) => { record.events.push([target.site, token, body]); return "receipt:"+body; },
    update:async (m, patch) => { record.rows = applyResult(record.rows,m,patch); },
  };
  return {record,queue,controller};
}

test("direct Wi-Fi / cellular handoffs interrupt stalled work and bypass a previous retry timer", async t => {
  t.mock.timers.enable({apis:["setTimeout"]});
  const attempts = [];
  const worker = createAutoSync(async signal => {
    attempts.push(signal);
    if (attempts.length === 1) await new Promise(resolve=>signal.addEventListener("abort",resolve));
    if (attempts.length === 2) throw Error("gateway");
  });
  const watcher = watchConnection({initialActive:true,probe:async()=>wifi,
    onChange:(type,active)=>worker.setAvailable(active && type!=="offline",type)});
  await tick();
  watcher.update(wifi);
  assert.equal(attempts.length,1);
  watcher.update(cell);
  assert.equal(attempts[0].aborted,true);
  await tick();
  assert.equal(attempts.length,2);
  watcher.update(wifi);
  await tick();
  assert.equal(attempts.length,3);
  t.mock.timers.tick(120_000);
  assert.equal(attempts.length,3);
  watcher.dispose();
  worker.dispose();
});

for (const state of [wifi,cell]) test("offline work resumes on "+state.type+" and on app foreground", async () => {
  let probe = down;
  const requests = [];
  const worker = createAutoSync(async () => { requests.push("upload"); });
  const watcher = watchConnection({initialActive:true,probe:async()=>probe,
    onChange:(type,active)=>worker.setAvailable(active && type!=="offline",type)});
  await tick();
  worker.wake();
  watcher.update({...state,isInternetReachable:false});
  assert.equal(requests.length,0);
  watcher.update(state);
  watcher.update(state);
  await tick();
  assert.equal(requests.length,1);
  watcher.setActive(false);
  watcher.update(down);
  watcher.update(state);
  worker.wake();
  assert.equal(requests.length,1);
  probe=state;
  watcher.setActive(true);
  await tick();
  assert.equal(requests.length,2);
  watcher.dispose();
  worker.dispose();
});

test("an old network read cannot override a newer callback and a missed reconnection is probed", async t=>{
  t.mock.timers.enable({apis:["setTimeout"]});
  let resolveFirst, calls=0;
  const events=[];
  const watcher=watchConnection({initialActive:true,probe:async()=>++calls===1?new Promise(resolve=>{resolveFirst=resolve;}):cell,
    onChange:network=>events.push(network)});
  watcher.update(down);
  resolveFirst(wifi);
  await tick();
  assert.deepEqual(events,["offline"]);
  t.mock.timers.tick(30_000);
  await tick();
  assert.deepEqual(events,["offline","cellular"]);
  watcher.dispose();
  t.mock.timers.tick(120_000);
  assert.equal(calls,2);
  assert.equal(connectionOf({type:"NONE"}),"offline");
  assert.equal(connectionOf({}),"unknown");
});

test("a timeout aborts the individual request and leaves the queue signal usable", async t=>{
  t.mock.timers.enable({apis:["setTimeout"]});
  const parent=new AbortController();
  const pending=withDeadline(parent.signal,signal=>new Promise((_,reject)=>{
    signal.addEventListener("abort",()=>reject(Error("deadline")));
  }),10);
  t.mock.timers.tick(10);
  await assert.rejects(pending,/deadline/);
  assert.equal(parent.signal.aborted,false);
  parent.abort();
  await assert.rejects(withDeadline(parent.signal,async()=>assert.fail()),/suspendue/);
});

test("one dossier error cannot starve other sites, expose a different account or change destinations",async()=>{
  const rows=[entry("bad"),{...entry("other"),destination:{...target,subject:"other"}},
    {...entry("previous"),destination:{...target,site:"east"}},{...entry("draft"),stage:"En cours"},
    {...entry("sent"),portalReceipt:"confirmed"},{...entry("new"),destination:undefined}];
  const {record,queue}=fixture(assignDestination(rows,link));
  const send=queue.send;
  queue.send=async(...args)=>args[2]==="content:bad"?Promise.reject(new PortalError(415,"bad")):send(...args);
  await runPortalQueue(queue);
  assert.deepEqual(record.events,[["east","access","content:previous"],["north","access","content:new"]]);
  assert.equal(record.rows[0].transfer,"En échec");
  assert.equal(record.rows[1].portalReceipt,undefined);
  assert.equal(record.rows[2].transfer,"Synchronisé");
  assert.ok(record.rows[2].syncedAt>0);
  assert.equal(record.rows[4].portalReceipt,"confirmed");
  assert.equal("refresh" in record.rows[5].destination,false);
  await runPortalQueue({...queue,rows:record.rows});
  assert.equal(record.events.length,2);
});

test("a 401 renews once, rotates before retry and never reports an unconfirmed delivery",async()=>{
  const {record,queue}=fixture([entry("a")]);
  const sequence=[];
  queue.refresh=async refresh=>{sequence.push(refresh);return {...valid,access:"new",refresh:"rotated"};};
  queue.rotate=async next=>{sequence.push(next.refresh);};
  queue.send=async(_,token)=>{sequence.push(token);throw new PortalError(401,"expired");};
  await assert.rejects(runPortalQueue(queue),PortalError);
  assert.deepEqual(sequence,["access","refresh","rotated","new"]);
  assert.equal(record.rows[0].portalReceipt,undefined);
});

test("an interrupted legacy upload replays the persisted file only, a late receipt cannot overwrite another destination",async()=>{
  const {record,queue,controller}=fixture([{...entry("a"),dossierFile:false}]);
  const update=queue.update;
  let disk;
  queue.update=async(m,patch,content)=>{if(content)disk=content;await update(m,patch);};
  queue.send=async(_,__,body)=>{assert.equal(disk,body);controller.abort();return "late";};
  await runPortalQueue(queue);
  assert.equal(record.rows[0].portalReceipt,undefined);
  assert.equal(record.rows[0].dossierFile,true);
  await assert.rejects(runPortalQueue({...queue,rows:record.rows,signal:new AbortController().signal,
    prepare:()=>assert.fail(),read:async()=>disk,send:async()=>{throw new PortalError(503,"service");}}),
    error=>error instanceof PortalError && error.status===503);
  assert.equal(record.rows[0].uploadIssue,undefined);
  const switched={...entry("a"),destination:{...target,site:"other"}};
  assert.equal(applyResult([switched],entry("a"),{portalReceipt:"late"})[0],switched);
});

test("assigned missions share one refresh and stop when Keycloak refuses the session",async t=>{
  let refreshes=0;
  t.mock.method(globalThis,"fetch",async(url,init)=>{
    if(String(url).endsWith("/token")){
      refreshes++;
      return refreshes===1?Response.json({access_token:"fresh",refresh_token:"rotated",expires_in:300}):
        Response.json({error:"invalid_grant"},{status:400});
    }
    assert.equal(init.headers.get("Authorization"),"Bearer fresh");
    return new Response(null,{status:url==="denied"?401:204});
  });
  const session=createFieldApi({access:"expired",expires:0,refresh:"first"});
  await Promise.all([session.fetcher("mission"),session.fetcher("observations")]);
  assert.equal(refreshes,1);
  await assert.rejects(session.fetcher("denied"),e=>e instanceof SyncHttpError && e.status===401);
  assert.equal(refreshes,2);
});
