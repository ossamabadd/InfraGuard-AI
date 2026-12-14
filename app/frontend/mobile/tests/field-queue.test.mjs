import {test} from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {fieldJobs,parseFieldLink,runFieldQueue,savedQueueState} from "../src/fieldQueue.ts";
import {createFieldApi} from "../src/fieldApi.ts";
import {prepareJob,SyncHttpError} from "../src/remoteOutbox.ts";

const scope={api:"https://api.example",issuer:"https://login.example/realms/field"};
const owner=randomUUID();
const job=()=>prepareJob({owner,missionId:randomUUID(),baseRevision:1,remoteStatus:"IN_PROGRESS",
  controls:[{code:"OBS0",answer:"PASS",note:"",photos:[]}]},randomUUID);

test("a restart grant cannot stand in for an authorized upload credential",()=>{
  const link={...scope,subject:owner,refresh:"test",verifiedAt:123};
  assert.equal(parseFieldLink(null,scope),undefined);
  assert.equal(parseFieldLink(JSON.stringify({...link,refresh:undefined}),scope),undefined);
  assert.equal(parseFieldLink(JSON.stringify(link),{...scope,api:"https://elsewhere.example"}),undefined);
  assert.equal(parseFieldLink(JSON.stringify(link),{...scope,issuer:"https://elsewhere.example"}),undefined);
  assert.deepEqual(parseFieldLink(JSON.stringify(link),scope),{...scope,subject:owner,refresh:"test"});
});

test("a restart rechecks subjects, known IDs and site access before replay",async()=>{
  const allowed=job(),unknown=job(),revoked=job(),conflicting={...job(),state:"conflict"};
  const other={...job(),owner:randomUUID()};
  const book=Object.fromEntries([allowed,unknown,revoked,other,conflicting].map(j=>[j.missionId,{job:j}]));
  book[randomUUID()]={job:allowed};
  const jobs=fieldJobs(book,owner);
  assert.deepEqual(jobs,[allowed,unknown,revoked]);
  const sent=[];
  const index={missions:[{id:allowed.missionId},{id:revoked.missionId},{id:other.missionId}],unavailable:[revoked.missionId]};
  await runFieldQueue({jobs:[...jobs,other],owner,index,signal:new AbortController().signal,
    send:async(id,v)=>{sent.push(id);return v+1;},save:async j=>{book[j.missionId].job=j;}});
  assert.deepEqual(sent,[allowed.missionId,allowed.missionId]);
  assert.equal(book[allowed.missionId].job.state,"received");
  assert.equal(book[revoked.missionId].job,revoked);
});

test("a permanently rejected file keeps the draft and does not block later inspections",async()=>{
  const first=job(),second=job(),jobs=[first,second];
  const statuses=[];
  await runFieldQueue({jobs,owner,index:{missions:jobs.map(j=>({id:j.missionId})),unavailable:[]},
    signal:new AbortController().signal,send:async(id,v)=>{
      if(id===first.missionId)throw new SyncHttpError(413);
      return v+1;
    },save:async()=>{},onResult:j=>statuses.push(j)});
  assert.deepEqual(statuses.map(j=>j.state),["conflict","received"]);
  assert.deepEqual(statuses[0].steps,first.steps);
});

test("a cold offline restart preserves the annotated photo, replays each operation once and clears the locked status",async()=>{
  const photo={fileKey:"proof.jpg",name:"proof.jpg",marks:[{x:0.3,y:0.7}]};
  const controls=[{code:"OBS0",answer:"FAIL",note:"Joint",photos:[photo]}];
  const missionId=randomUUID();
  const first=prepareJob({missionId,owner,baseRevision:0,remoteStatus:"ASSIGNED",controls},randomUUID);
  const repairs={items:{},visible:[],verifiedAt:0};
  let disk=JSON.stringify({[missionId]:{controls,job:first}});
  const sent=[];
  async function reconnect(){
    const book=JSON.parse(disk);
    await runFieldQueue({jobs:fieldJobs(book,owner),owner,index:{missions:[{id:missionId}],unavailable:[]},
      signal:new AbortController().signal,
      send:async(id,revision,step)=>{
        assert.equal(id,missionId);
        if(step.type==="photo"){
          assert.equal(step.fileKey,photo.fileKey);
          assert.deepEqual(step.marks,photo.marks);
        }
        sent.push(step.id);
        return revision+1;
      },
      save:async job=>{book[missionId].job=job;disk=JSON.stringify(book);}});
  }
  assert.equal(savedQueueState(JSON.parse(disk),repairs,owner),"queued");
  assert.equal(savedQueueState(JSON.parse(disk),repairs,randomUUID()),"clear");
  await reconnect();
  await reconnect();
  const saved=JSON.parse(disk);
  assert.deepEqual(sent,first.steps.map(s=>s.id));
  assert.equal(saved[missionId].job.state,"received");
  assert.deepEqual(saved[missionId].controls,controls);
  assert.equal(savedQueueState(saved,repairs,owner),"clear");
});

test("locked status distinguishes a conflict from a queued repair for the linked account",()=>{
  const blocked={...job(),state:"conflict"};
  const book={[blocked.missionId]:{job:blocked}};
  const repairs={items:{one:{work:{id:"one",technicianId:owner},start:{id:randomUUID(),revision:0}}}};
  assert.equal(savedQueueState(book,repairs,owner),"queued");
  repairs.items.one.issue="Validation needed";
  assert.equal(savedQueueState(book,repairs,owner),"review");
  assert.equal(savedQueueState(book,{items:{}},owner),"review");
  assert.equal(savedQueueState({},repairs,owner),"review");
  assert.equal(savedQueueState(book,repairs,randomUUID()),"clear");
});

test("foreground and background requests share one durable credential rotation",async t=>{
  const rotations=[];
  t.mock.method(globalThis,"fetch",async()=>Response.json({access_token:"new",refresh_token:"rotated",expires_in:3600}));
  const session=createFieldApi({access:"",expires:0,refresh:"old"},async(a,b)=>{rotations.push([a,b]);});
  assert.deepEqual(await Promise.all([session.access(),session.access()]),["new","new"]);
  assert.deepEqual(rotations,[["old","rotated"]]);
});
