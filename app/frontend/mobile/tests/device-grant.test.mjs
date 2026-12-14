import assert from "node:assert/strict";
import {test} from "node:test";
import {parseDeviceGrant,unlockDeviceGrant} from "../src/deviceGrant.ts";
import {FIELD_ACCESS_MS,isFieldAccessCurrent} from "../src/fieldRetention.ts";

const scope={issuer:"https://id.test",api:"https://api.test"};
const grant={...scope,subject:"29329111-0483-4f7c-92e4-7993aeb38226",name:"Fixture",verifiedAt:1_780_000_000_000};
const checkpoint={verifiedAt:grant.verifiedAt,index:{cursor:"5"}};

test("cold unlock reads nothing if the device rejects local authentication",async()=>{
  const unread=async()=>assert.fail("Read before successful device verification");
  assert.equal(await unlockDeviceGrant({scope,authorize:async()=>false,readGrant:unread,readCheckpoint:unread,current:()=>true}),null);
});

test("offline grant has no token and cannot be replayed under another configuration",()=>{
  const data=JSON.stringify({...grant,accessToken:"not-allowed",refreshToken:"not-allowed"});
  assert.deepEqual(parseDeviceGrant(data,scope),grant);
  assert.equal(parseDeviceGrant(data,{...scope,api:"https://other.test"}),null);
});

test("successful offline restart keeps the original checkpoint and expiration",async()=>{
  const calls=[];
  let now=grant.verifiedAt+FIELD_ACCESS_MS-1;
  let stored=checkpoint;
  const unlock=()=>unlockDeviceGrant({
    scope,authorize:async()=>true,readGrant:async()=>JSON.stringify(grant),
    readCheckpoint:async subject=>{calls.push(subject);return stored},
    current:time=>isFieldAccessCurrent(time,now)
  });
  assert.deepEqual(await unlock(),{grant,checkpoint});
  assert.deepEqual(calls,[grant.subject]);
  stored={...checkpoint,verifiedAt:checkpoint.verifiedAt+1};
  assert.equal(await unlock(),null);
  now++;
  assert.equal(await unlock(),null);
  assert.deepEqual(calls,[grant.subject,grant.subject]);
});
