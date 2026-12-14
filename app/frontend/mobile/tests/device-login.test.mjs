import {test} from "node:test";
import assert from "node:assert/strict";
import {setImmediate as tick} from "node:timers/promises";

const issuer="https://login.example/realms/test";
process.env.EXPO_PUBLIC_INFRAGUARD_ISSUER=issuer;
const {authorizeDevice}=await import("../src/portalSync.ts");
const proof={challenge:"public-challenge",verifier:"private-verifier"};
const device={verification_uri:issuer+"/device",user_code:"ABCD-EFGH",device_code:"private",
  expires_in:90,interval:5};

test("device login never exposes the private device code, limits scopes and respects issuer backoff",async t=>{
  t.mock.timers.enable({apis:["setTimeout","Date"],now:5000});
  const calls=[];
  t.mock.method(globalThis,"fetch",async(url,init)=>{
    calls.push({url,time:Date.now(),body:new URLSearchParams(init.body)});
    if(calls.length===1)return Response.json(device);
    if(calls.length===2)return Response.json({error:"authorization_pending"},{status:400});
    if(calls.length===3)return Response.json({error:"slow_down"},{status:400});
    return Response.json({access_token:"token",refresh_token:"new",expires_in:100});
  });
  const shown=[];
  const result=authorizeDevice(new AbortController().signal,value=>shown.push(value),false,proof);
  await tick();
  assert.deepEqual(shown,[{code:device.user_code,url:device.verification_uri}]);
  assert.equal(calls[0].body.get("scope"),"openid profile");
  assert.equal(calls[0].body.get("code_challenge_method"),"S256");
  assert.equal(calls[0].body.get("code_challenge"),proof.challenge);
  assert.equal(calls[0].body.has("code_verifier"),false);
  for(const delay of [5000,5000,10000]){t.mock.timers.tick(delay);await tick();}
  assert.deepEqual(calls.map(call=>call.time),[5000,10000,15000,25000]);
  assert.equal(calls[1].body.get("device_code"),"private");
  assert.equal(calls[1].body.get("code_verifier"),proof.verifier);
  assert.equal((await result).access,"token");
});

test("long-lived notebook login can fall back to a regular session and cancel before polling",async t=>{
  const scopes=[];
  t.mock.method(globalThis,"fetch",async(_,init)=>{
    scopes.push(new URLSearchParams(init.body).get("scope"));
    return scopes.length===1?Response.json({error:"invalid_scope"},{status:400}):Response.json(device);
  });
  const controller=new AbortController();
  const waiting=authorizeDevice(controller.signal,()=>{},true,proof);
  await tick();
  controller.abort();
  await assert.rejects(waiting,/annulée/);
  assert.deepEqual(scopes,["openid profile offline_access","openid profile"]);
});

test("a device verification page must belong to the configured realm",async t=>{
  t.mock.method(globalThis,"fetch",async()=>Response.json({...device,verification_uri:issuer+"-other/device"}));
  await assert.rejects(authorizeDevice(new AbortController().signal,()=>assert.fail("unsafe URL"),false,proof),/invalide/);
});
