import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import test from "node:test";
import { prepareJob, runJob, httpSend, SyncHttpError, recover409, resolvedDraft, fromFieldSnapshot, changesForUpload } from "../src/remoteOutbox.ts";

function fixture(){
  return prepareJob({owner:randomUUID(),missionId:randomUUID(),baseRevision:0,remoteStatus:"ASSIGNED",
    controls:[{code:"FND",answer:"FAIL",note:"Crack",photos:[{fileKey:"storage/ref",name:"photo.jpg",marks:[{x:0.1,y:0.2}]}]}]},randomUUID);
}

test("retries the same photo operation after a lost receipt and confirms only on final receipt",async()=>{
  let job=fixture(); const original=job;
  const accepted=new Map(); let loseReceipt=true;
  const send=async(_mission,revision,step)=>{
    if(accepted.has(step.id)) return accepted.get(step.id);
    accepted.set(step.id,revision+1);
    if(step.type==="photo"&&loseReceipt){loseReceipt=false;throw new Error("Network interrupted");}
    return revision+1;
  };
  const save=async next=>{job=structuredClone(next);};
  await assert.rejects(runJob(job,job.owner,send,save),/Network interrupted/);
  assert.equal(job.state,"queued");
  assert.equal(job.steps[0].id,original.steps[2].id);
  const final=await runJob(job,job.owner,send,save);
  assert.equal(accepted.size,4);
  assert.equal(final.revision,4);
  assert.equal(final.state,"received");
  assert.equal(final.steps.length,0);
});

test("stale server revision preserves field edits and halts the queue",async()=>{
  const job=fixture();
  const saved=[];
  async function send(){throw new SyncHttpError(409);}
  const result=await runJob(job,job.owner,send,async state=>{saved.push(state);});
  assert.equal(result.state,"conflict");
  assert.deepEqual(result.steps,job.steps);
  assert.equal(saved.length,1);
  await assert.rejects(runJob(job,randomUUID(),send,async()=>{}),/another inspector/);
});

test("transport does not label an unconfirmed server response as submitted",async()=>{
  const job=fixture();
  const send=httpSend({baseUrl:"https://localhost:8443",token:async()=>"local-test-session",
    photoFile:async()=>new Blob([]),fetcher:async(url,init)=>{
      assert.match(url,/\/inspection\/transitions$/);
      assert.equal(init.redirect,"error");
      return new Response(JSON.stringify({state:{revision:4,status:"IN_PROGRESS"}}));
    }});
  await assert.rejects(send(job.missionId,3,job.steps.at(-1)),/not confirmed/);
  assert.throws(()=>httpSend({baseUrl:"http://example.com",token:async()=>"",photoFile:async()=>new Blob([])}),
    /HTTPS origin/);
});

test("an interrupted photo survives a cold restart and only the missing part is sent again",async()=>{
  const initial=fixture();
  const photo=initial.steps.find(step=>step.type==="photo");
  const encoded=Buffer.alloc(271973,0x5a).toString("base64");
  const sha=value=>createHash("sha256").update(value).digest("hex");
  const transfer="/inspection/photo-transfers/"+photo.photoId;
  let disk=JSON.stringify(initial);
  const parts=new Map(), requests=[];
  async function launch(network){
    const job=JSON.parse(disk);
    const send=httpSend({baseUrl:"https://localhost:8443",token:async()=>"local-test-session",
      photoBase64:async step=>{assert.equal(step.fileKey,photo.fileKey);return encoded;},
      photoDigest:async value=>sha(value),
      fetcher:async(url,init)=>{
        const path=new URL(url).pathname.replace("/api/v1/missions/"+initial.missionId,"");
        requests.push(path);
        if(path==="/transitions")return Response.json({state:{revision:1}});
        if(path==="/inspection/observations/FND")return Response.json({revision:2});
        if(path===transfer){
          const body=JSON.parse(init.body);
          assert.equal(body.operationId,photo.id);
          assert.equal(body.baseRevision,2);
          assert.equal(body.expectedDigest,sha(encoded));
          assert.deepEqual(body.marks,photo.marks);
          return Response.json({received:[...parts.keys()],completedRevision:null});
        }
        if(path.startsWith(transfer+"/parts/")){
          const part=Number(path.split("/").at(-1));
          if(part===1&&network==="wifi")return new Response(null,{status:503});
          assert.equal(parts.has(part),false,"a confirmed part must not be resent");
          parts.set(part,JSON.parse(init.body).base64);
          return new Response(null,{status:204});
        }
        if(path===transfer+"/complete"){
          assert.equal(sha(parts.get(0)+parts.get(1)),sha(encoded));
          return Response.json({revision:3});
        }
        assert.equal(path,"/inspection/transitions");
        return Response.json({state:{revision:4,status:"PENDING_REVIEW"}});
      }});
    return runJob(job,job.owner,send,async next=>{disk=JSON.stringify(next);});
  }
  await assert.rejects(launch("wifi"),error=>error instanceof SyncHttpError&&error.status===503);
  assert.equal(JSON.parse(disk).state,"queued");
  assert.deepEqual(JSON.parse(disk).steps,[photo,initial.steps.at(-1)]);
  assert.deepEqual([...parts.keys()],[0]);
  const offset=requests.length;
  assert.equal((await launch("cellular")).state,"received");
  await launch("wifi");
  assert.deepEqual(requests.slice(offset),[transfer,transfer+"/parts/1",transfer+"/complete","/inspection/transitions"]);
  assert.deepEqual(JSON.parse(disk).steps,[]);
});

test("a lost completion response recovers the photo receipt without sending any bytes twice",async()=>{
  const job=fixture();
  const photo=job.steps.find(step=>step.type==="photo");
  const calls=[];
  const send=httpSend({baseUrl:"https://localhost:8443",token:async()=>"test",
    photoBase64:async()=>"YWJj",photoDigest:async()=>"b".repeat(64),
    fetcher:async(url,init)=>{
      calls.push(new URL(url).pathname);
      assert.equal(JSON.parse(init.body).operationId,photo.id);
      return Response.json({received:[],completedRevision:3});
    }});
  assert.equal(await send(job.missionId,2,photo),3);
  assert.deepEqual(calls,["/api/v1/missions/"+job.missionId+"/inspection/photo-transfers/"+photo.photoId]);
});

test("conflict recovery asks before replacing a server response and keeps confirmed photos",()=>{
  const initial=fixture();
  const uploaded=initial.steps.find(s=>s.type==="photo");
  const second={...uploaded,id:randomUUID(),photoId:randomUUID(),fileKey:"storage/second"};
  const job={...initial,steps:[...initial.steps.slice(0,-1),second,initial.steps.at(-1)],state:"conflict",failedStatus:409};
  const remote={missionId:job.missionId,revision:7,status:"IN_PROGRESS",observations:[{item_code:"FND",answer:"PASS",note:"Remote answer"}],photos:[{id:uploaded.photoId,item_code:"FND"}]};
  assert.throws(()=>recover409(job,job.owner,remote,{},randomUUID),/Choisissez/);
  assert.throws(()=>recover409(job,randomUUID(),remote,{FND:"local"},randomUUID),/autre inspecteur/);
  assert.throws(()=>recover409(job,job.owner,{...remote,status:"APPROVED"},{FND:"local"},randomUUID),/ne peut pas/);
  const remoteWins=recover409(job,job.owner,remote,{FND:"server"},randomUUID);
  assert.deepEqual(remoteWins.steps.map(s=>s.type),["photo","submit"]);
  assert.equal(remoteWins.steps[0].fileKey,second.fileKey);
  assert.notEqual(remoteWins.steps[0].photoId,second.photoId);
  const localWins=recover409(job,job.owner,remote,{FND:"local"},randomUUID);
  assert.deepEqual(localWins.steps.map(s=>s.type),["observe","photo","submit"]);
  assert.equal(localWins.steps[0].note,"Crack");
  assert.equal(localWins.revision,7);
  assert.equal(localWins.state,"queued");
  assert.equal(job.state,"conflict");
});


test("resolved notebook shows the chosen notes, answers and GPS, retaining all local photo references",()=>{
  const job={...fixture(),state:"conflict",failedStatus:409};
  const remote={missionId:job.missionId,revision:7,status:"IN_PROGRESS",observations:[
    {item_code:"FND",answer:"PASS",note:"Verified",latitude:34,longitude:-6,measured_at:"2026-12-10T16:00:00Z"},
    {item_code:"NEXT",answer:"NOT_APPLICABLE",note:"No signage"}
  ],photos:[{id:randomUUID(),item_code:"FND"}]};
  const photos=[{fileKey:"storage/ref",name:"photo.jpg",width:1200,height:800,marks:[{x:0.1,y:0.2}]}];
  const local=[{code:"FND",answer:"FAIL",note:"Crack",photos},{code:"NEXT",note:"",photos:[]}];
  const resolve=choice=>resolvedDraft(local,remote,recover409(job,job.owner,remote,{FND:choice},randomUUID));
  const server=resolve("server");
  assert.equal(server.controls[0].note,"Verified");
  assert.equal(server.controls[0].answer,"PASS");
  assert.equal(server.controls[0].position.longitude,-6);
  assert.equal(server.controls[1].answer,"NOT_APPLICABLE");
  assert.equal(server.photoCounts.FND,1);
  assert.deepEqual(server.controls[0].photos,photos);
  const own=resolve("local");
  assert.equal(own.controls[0].position,undefined);
  assert.deepEqual(own.controls[0].photos,photos);
  assert.equal(own.controls[0].note,"Crack");
  assert.equal(local[0].answer,"FAIL");
});

test("correction drafts retain server evidence and send only modified observations",()=>{
  const r={missionId:randomUUID(),revision:11,status:"CORRECTION_REQUIRED",
    correctionReason:"Describe the crack in more detail",
    observations:[{item_code:"FND",answer:"FAIL",note:"Crack"}],
    photos:[{id:randomUUID(),item_code:"FND"}]};
  const draft=fromFieldSnapshot([{code:"FND"}],r);
  assert.equal(draft.photoCounts.FND,1);
  assert.equal(draft.controls[0].photos.length,0);
  assert.equal(draft.controls[0].note,"Crack");
  assert.equal(changesForUpload(draft.controls,draft.baseline)[0].answer,undefined);
  draft.controls[0].note="Crack along the frame";
  assert.equal(changesForUpload(draft.controls,draft.baseline)[0].answer,"FAIL");
  const local=fixture();
  const validation=fromFieldSnapshot([{code:"FND"}],r,{...local,state:"conflict",failedStatus:422});
  assert.equal(validation.controls[0].photos[0].fileKey,"storage/ref");
  assert.equal(validation.photoCounts.FND,1);
});
