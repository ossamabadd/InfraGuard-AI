import {test} from "node:test";
import assert from "node:assert/strict";
import {emptyIndex,groupFieldRounds,pullFieldIndex} from "../src/fieldIndex.ts";

const item=(id,revision=1)=>({id,siteName:"A",equipmentName:id,status:"IN_PROGRESS",revision,checklistVersion:1,dueAt:"2027-01-01"});

test("field rounds preserve planned order, put actionable work first and accept legacy checkpoints",()=>{
 const stop=(id,n)=>({...item(id),roundId:"tour",roundName:"Travée nord",stopNumber:n});
 const source=[{...item("archived"),status:"APPROVED",dueAt:"2026-02-01"},
   stop("b",2),{...stop("a",1),status:"PENDING_REVIEW"},{...item("legacy"),dueAt:"2027-02-01"}];
 const rounds=groupFieldRounds(source.values());
 assert.deepEqual(rounds.map(r=>r.name),["Travée nord","legacy","archived"]);
 assert.deepEqual(rounds[0].stops.map(s=>s.id),["a","b"]);
 assert.equal(rounds[0].remaining,1);
 assert.equal(source[1].id,"b");
});

test("merges paged changes and checks every cached assignment, including local drafts",async()=>{
 const old={cursor:"3",scope:"a",missions:[item("old")],unavailable:[]}; const calls=[];
 const drafts=Array.from({length:280},(_,i)=>"draft-"+i);
 const next=await pullFieldIndex(old,drafts,async data=>{
   calls.push(data);
   if(calls.length===1)return {cursor:"5",scope:"a",missions:[item("new")],unavailable:["old"],reset:false,hasMore:true};
   return {cursor:"6",scope:"a",missions:[item("new",2)],unavailable:["draft-270"],reset:false,hasMore:false};
 });
 assert.deepEqual(calls.map(x=>[x.after,x.knownIds.length]),[["3",256],["5",25]]);
 assert.deepEqual(next.missions,[item("new",2)]);
 assert.deepEqual(next.unavailable,["old","draft-270"]);
 assert.deepEqual(old.missions,[item("old")]);
});

test("a grant change resets the mission index without deleting local drafts",async()=>{
 const old={cursor:"10",scope:"a",missions:[item("old")],unavailable:[]};
 const result=await pullFieldIndex(old,["old"],async()=>({
   cursor:"4",scope:"b",reset:true,missions:[item("now-available")],unavailable:["old"],hasMore:false
 }));
 assert.equal(result.cursor,"4");assert.deepEqual(result.unavailable,["old"]);
 assert.deepEqual(result.missions,[item("now-available")]);
});

test("a stalled cursor stops instead of looping",async()=>{
 await assert.rejects(pullFieldIndex(emptyIndex,[],async()=>({
   cursor:"0",scope:"s",missions:[],unavailable:[],reset:false,hasMore:true
 })),/n’avance/);
});
