import {test} from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {emptyRepairs,mergeRepairs,runRepairs,submitRepair,updateRepair,repairPending,repairProgressWriter} from "../src/repairQueue.ts";
import {SyncHttpError} from "../src/remoteOutbox.ts";

const owner=randomUUID();
const work={id:randomUUID(),technicianId:owner,status:"ASSIGNED",revision:0};
const draft={work,start:{id:randomUUID(),revision:0},note:"Reprise terminée",proof:{file:"img",id:randomUUID()}};
const queued=submitRepair(draft,randomUUID);
const pending=updateRepair(mergeRepairs(emptyRepairs,[work],owner,1000),queued);

test("a late repair response cannot overwrite notes written during a slow synchronization",async()=>{
  let live=pending;
  const save=repairProgressWriter(live,()=>live,async next=>{live=next;});
  const refreshed=mergeRepairs(live,[work],owner,2000);
  await save(refreshed);
  await save({...refreshed,verifiedAt:2100});
  const newWork={...work,id:randomUUID(),status:"IN_PROGRESS"};
  live=updateRepair(live,{work:newWork,note:"Saisie hors ligne"});
  await assert.rejects(save({...refreshed,verifiedAt:3000}),/a changé/);
  assert.equal(live.items[newWork.id].note,"Saisie hors ligne");
  assert.equal(live.items[work.id].finish.id,queued.finish.id);
});

test("offline repair requires an assigned start, a note and a photograph",()=>{
  assert.throws(()=>submitRepair({...draft,start:undefined},randomUUID));
  assert.throws(()=>submitRepair({...draft,note:" "},randomUUID));
  assert.throws(()=>submitRepair({...draft,proof:undefined},randomUUID));
  assert.throws(()=>submitRepair(queued,randomUUID));
  assert.equal(queued.finish.revision,1);
  assert.notEqual(queued.start.id,queued.finish.id);
});

test("repair receipts survive a restart and do not resend a confirmed photograph",async()=>{
  let book=pending, interrupted=true;
  const history=[];
  const transport={
    async advance(id,op,status){
      history.push([id,status,op.id]);
      if(status==="READY_FOR_REVIEW"&&interrupted){interrupted=false;throw Error("offline");}
      return {revision:op.revision+1,status};
    },
    async upload(id,proof){history.push([id,"photo",proof.id]);},
  };
  const pass=()=>runRepairs({book,owner,signal:new AbortController().signal,transport,
    save:async next=>{book=JSON.parse(JSON.stringify(next));}});
  await assert.rejects(pass(),/offline/);
  assert.equal(book.items[work.id].proof.received,true);
  assert.equal(book.items[work.id].start,undefined);
  assert.equal(repairPending(book.items[work.id]),true);
  book=mergeRepairs(book,[{...work,status:"IN_PROGRESS",revision:1}],owner,2000);
  await pass();await pass();
  assert.deepEqual(history.map(h=>h[1]),["IN_PROGRESS","photo","READY_FOR_REVIEW","READY_FOR_REVIEW"]);
  assert.deepEqual(history[2],history[3]);
  assert.equal(book.items[work.id].work.status,"READY_FOR_REVIEW");
  assert.equal(repairPending(book.items[work.id]),false);
});

test("scope changes hide repairs and preserve local work without transmitting it",async()=>{
  const book=mergeRepairs(pending,[{...work,technicianId:randomUUID()}],owner,2000);
  assert.deepEqual(book.visible,[]);
  assert.equal(book.items[work.id].note,draft.note);
  const unexpected=()=>assert.fail("revoked repair must not run");
  await runRepairs({book,owner,signal:new AbortController().signal,save:unexpected,
    transport:{advance:unexpected,upload:unexpected}});
  assert.deepEqual(mergeRepairs(book,[work],owner,3000).visible,[work.id]);
});

test("concurrent work requires manual review and leaves local instructions and proofs intact",async()=>{
  const book=await runRepairs({book:pending,owner,signal:new AbortController().signal,save:async()=>{},
    transport:{advance:async()=>{throw new SyncHttpError(409);},upload:()=>assert.fail()}});
  assert.match(book.items[work.id].issue,/changé/);
  assert.deepEqual(book.items[work.id].proof,draft.proof);
  assert.equal(repairPending(book.items[work.id]),false);
});

test("an invalid result does not mark a repair as delivered",async()=>{
  await assert.rejects(runRepairs({book:pending,owner,signal:new AbortController().signal,
    save:()=>assert.fail(),transport:{advance:async()=>({status:"CLOSED",revision:1}),upload:()=>assert.fail()}}),
    /non confirmé/);
});
