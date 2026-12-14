import {test} from "node:test";
import assert from "node:assert/strict";
import {FIELD_ACCESS_MS,checkpointFromDisk,hasUsableCopy,hasNewCorrection,isFieldAccessCurrent,needsDownload,priorSubmission,pruneFieldCache} from "../src/fieldRetention.ts";

const verifiedAt=1730000000000;
const lastMinute=verifiedAt+FIELD_ACCESS_MS-60_000;
const deadline=verifiedAt+FIELD_ACCESS_MS;
const clean={cachedAt:verifiedAt,controls:[{code:"c",note:"Server note",photos:[]}]};
const legacy={controls:[{code:"c",note:"Old and potentially unsynced",photos:[]}]};
const local={...clean,cachedAt:undefined,controls:[{code:"c",note:"New note",photos:[]}]};
const photo={...clean,controls:[{code:"c",note:"",photos:[{fileKey:"proof"}]}]};
const queued={...clean,job:{state:"queued",steps:[{type:"submit"}]}};
const conflict={...clean,job:{state:"conflict",steps:[{type:"submit"}]}};
const received={...clean,job:{state:"received",steps:[]}};

test("a correction is downloaded only after the matching submission has been acknowledged",()=>{
  const mission={id:"stop",revision:6,status:"CORRECTION_REQUIRED"};
  const entry={...photo,job:{...received.job,missionId:"stop",revision:5}};
  assert.equal(hasNewCorrection(entry,mission),true);
  for(const saved of [undefined,local,queued,conflict])assert.equal(hasNewCorrection(saved,mission),false);
  for(const changed of [{id:"other"},{revision:5},{status:"APPROVED"}])
    assert.equal(hasNewCorrection(entry,{...mission,...changed}),false);
  const previous=priorSubmission(entry);
  assert.equal(previous.receipt,entry.job);
  const corrected={...clean,previous};
  assert.deepEqual(pruneFieldCache({corrected},deadline,[],true),{corrected});
  assert.deepEqual(corrected.controls[0].photos,[]);
  const second=priorSubmission({...corrected,job:{...entry.job,revision:9},
    controls:[{code:"c",photos:[{fileKey:"another"}]}]});
  assert.deepEqual(second.photos.c,[{fileKey:"proof"},{fileKey:"another"}]);
  assert.deepEqual(previous.photos.c,[{fileKey:"proof"}]);
});

test("prefetch only refreshes old read-only checklists, never local answers, photos or receipts",()=>{
  const draft=entry=>({...entry,bundle:{mission:{revision:10}}});
  assert.equal(needsDownload(undefined,10,lastMinute),true);
  assert.equal(needsDownload(draft(clean),10,lastMinute),false);
  assert.equal(needsDownload(draft(clean),11,lastMinute),true);
  assert.equal(needsDownload(draft(clean),10,deadline),true);
  for(const saved of [legacy,local,queued,photo,conflict,received]){
    assert.equal(needsDownload(draft(saved),11,deadline),false);
  }
});

test("offline access stays valid up to 72 hours and rejects timestamps earlier than verification",()=>{
  assert.equal(isFieldAccessCurrent(verifiedAt,lastMinute),true);
  assert.equal(isFieldAccessCurrent(verifiedAt,deadline),false);
  assert.equal(isFieldAccessCurrent(verifiedAt,verifiedAt-1),false);
  assert.equal(isFieldAccessCurrent(0,lastMinute),false);
  assert.equal(hasUsableCopy(clean,deadline),false);
  assert.equal(hasUsableCopy(local,deadline),true);
});

test("cached data without an online lease cannot grant access",()=>{
  const index={scope:"scope",cursor:"2",missions:[],unavailable:[]};
  assert.equal(checkpointFromDisk(null),null);
  assert.equal(checkpointFromDisk("{"),null);
  assert.equal(checkpointFromDisk(JSON.stringify(index)),null);
  assert.equal(checkpointFromDisk(JSON.stringify({verifiedAt,index:{}})),null);
  assert.deepEqual(checkpointFromDisk(JSON.stringify({verifiedAt,index})),{verifiedAt,index});
});

test("expiration, revocation and manual clearing remove only server-only copies",()=>{
  const notebook={clean,legacy,local,photo,queued,conflict,received};
  const protectedEntries={legacy,local,photo,queued,conflict,received};
  assert.equal(pruneFieldCache(notebook,lastMinute),notebook);
  assert.deepEqual(pruneFieldCache(notebook,deadline),protectedEntries);
  assert.deepEqual(pruneFieldCache(notebook,lastMinute,Object.keys(notebook)),protectedEntries);
  assert.deepEqual(pruneFieldCache(notebook,lastMinute,[],true),protectedEntries);
  assert.equal(notebook.clean,clean);
});
