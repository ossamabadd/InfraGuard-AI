import * as SecureStore from "expo-secure-store";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {CryptoDigestAlgorithm,digestStringAsync} from "expo-crypto";
import {File} from "expo-file-system";
import {createFieldApi} from "./fieldApi";
import {fieldJobs,parseFieldLink,runFieldQueue,savedQueueState,type FieldLink} from "./fieldQueue";
import {emptyIndex,pullFieldIndex,type FieldIndex,type PullBatch} from "./fieldIndex";
import {checkpointFromDisk} from "./fieldRetention";
import {photoUri} from "./media";
import {portalApi as api,portalIssuer as issuer,type PortalToken} from "./portalSync";
import {httpSend,SyncHttpError,type Job} from "./remoteOutbox";
import {loadFieldBook,saveFieldBook} from "./storage";
import {loadRepairs,saveRepairs,syncRepairs} from "./repairStore";
import {repairPending} from "./repairQueue";

type Session=ReturnType<typeof createFieldApi>;
const linkKey="infraguard.field-transfers.v1";
export const grantKey="infraguard.field-restart.v1";
export const grantOptions={keychainAccessible:SecureStore.WHEN_PASSCODE_SET_THIS_DEVICE_ONLY};
export const clearGrant=()=>SecureStore.deleteItemAsync(grantKey,grantOptions);
const scope={api,issuer};
const options={keychainAccessible:SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY};
export const indexKey=(subject:string)=>"infraguard.field-index.v1."+subject;
export const readCheckpoint=async(subject:string)=>checkpointFromDisk(await AsyncStorage.getItem(indexKey(subject)));
const readLink=async()=>parseFieldLink(await SecureStore.getItemAsync(linkKey),scope);
const writeLink=(link:FieldLink)=>SecureStore.setItemAsync(linkKey,JSON.stringify(link),options);
const removeLink=()=>SecureStore.deleteItemAsync(linkKey);

// A headless task must finish saving its last receipt before a foreground
// notebook can be loaded. Retire old sessions before changing the account.
let pending=Promise.resolve();
function exclusive<T>(action:()=>Promise<T>) {
  const result=pending.then(action);
  pending=result.then(()=>{},()=>{});
  return result;
}

export const forgetFieldLink=()=>exclusive(removeLink);
export const endFieldSession=()=>exclusive(async()=>{await removeLink();await clearGrant();});
export const hasFieldLink=()=>exclusive(async()=>!!await readLink());
function rememberedApi(subject:string,token:PortalToken) {
  return createFieldApi(token,(previous,refresh)=>exclusive(async()=>{
    const current=await readLink();
    if(current?.subject===subject && current.refresh===previous)await writeLink({...current,refresh});
  }));
}

export function startFieldSession(subject:string,token:PortalToken,remember:boolean) {
  return exclusive(async()=>{
    if(!remember||!token.refresh){
      await removeLink();
      return createFieldApi(token);
    }
    await writeLink({...scope,subject,refresh:token.refresh});
    return rememberedApi(subject,token);
  });
}

/** Only called after a successful, independent device unlock by this subject. */
export function resumeFieldSession(subject:string) {
  return exclusive(async()=>{
    const link=await readLink();
    if(link?.subject!==subject)return null;
    return rememberedApi(subject,{access:"",refresh:link.refresh,expires:0});
  });
}

export function fieldSender(session:Session,signal:AbortSignal) {
  return httpSend({baseUrl:api,token:()=>session.access(signal),
    fetcher:(url,init)=>session.fetcher(url,{...init,signal}),
    photoDigest:base64=>digestStringAsync(CryptoDigestAlgorithm.SHA256,base64),
    photoBase64:async step=>{
      const uri=await photoUri(step.fileKey).catch(()=>{throw new SyncHttpError(422);});
      const file=new File(uri);
      if(file.size>2*1024*1024)throw new SyncHttpError(413);
      return file.base64();
    }});
}

export async function readField<T>(session:Session,path:string,init:RequestInit={}) {
  const response=await session.fetcher(api+"/api/v1"+path,init);
  if(!response.ok)throw new SyncHttpError(response.status);
  return await response.json() as T;
}

export function refreshFieldIndex(session:Session,index:FieldIndex,known:string[],signal?:AbortSignal) {
  return pullFieldIndex(index,known,input=>readField<PullBatch>(session,"/field-sync",{
    method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(input),signal,
  }));
}

async function loadQueues(subject:string) {
  const raw=await loadFieldBook(subject);
  const book=(raw?JSON.parse(raw):{}) as Record<string,{job?:Job}>;
  return {book,repairs:await loadRepairs(subject)};
}

export const savedFieldState=()=>exclusive(async()=>{
  const link=await readLink();
  if(!link)return "unlinked" as const;
  const {book,repairs}=await loadQueues(link.subject);
  return savedQueueState(book,repairs,link.subject);
});

/** Closed-app worker. It never opens the UI or extends the offline access window. */
export function syncSavedField(signal:AbortSignal) {
  return exclusive(async()=>{
    if(signal.aborted||!api||!issuer)return;
    const link=await readLink();
    if(!link)return;
    const subject=link.subject;
    const {book,repairs}=await loadQueues(subject);
    const jobs=fieldJobs(book,subject);
    const work=Object.values(repairs.items).some(row=>row.work.technicianId===subject&&repairPending(row));
    if(signal.aborted||(!jobs.length&&!work))return;
    const session=createFieldApi({access:"",refresh:link.refresh,expires:0},
      (_,refresh)=>writeLink({...link,refresh}));
    try{
      const identity=await readField<{subject:string;roles:string[]}>(session,"/session",{signal});
      if(identity.subject!==subject){await removeLink();return;}
      const previous=await readCheckpoint(subject);
      const index=await refreshFieldIndex(session,previous?.index??emptyIndex,Object.keys(book),signal);
      if(signal.aborted)return;
      if(previous)await AsyncStorage.setItem(indexKey(subject),JSON.stringify({...previous,index}));
      await runFieldQueue({jobs,owner:subject,index,signal,send:fieldSender(session,signal),
        save:async job=>{
          book[job.missionId]={...book[job.missionId],job};
          await saveFieldBook(subject,JSON.stringify(book));
        }});
      if(work&&!signal.aborted&&identity.roles.includes("technician"))
        await syncRepairs(session,subject,repairs,signal,next=>saveRepairs(subject,next));
    }catch(error){
      if(signal.aborted)return;
      if(error instanceof SyncHttpError&&(error.status===401||error.status===403)){
        if(error.status===403)await AsyncStorage.removeItem(indexKey(subject));
        await removeLink();
        return;
      }
      throw error;
    }
  });
}
