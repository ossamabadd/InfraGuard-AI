import type {FieldControl,Job} from "./remoteOutbox";
import type {FieldIndex,RemoteMission} from "./fieldIndex";

export const FIELD_ACCESS_MS=72*60*60*1000;

export type Submission={receipt:Job;photos:Record<string,FieldControl["photos"]>};
type Entry={cachedAt?:number;job?:Job;previous?:Submission;controls:FieldControl[]};
export type AccessCheckpoint={index:FieldIndex;verifiedAt:number};

export function isFieldAccessCurrent(verifiedAt:number,now:number){
  return Number.isSafeInteger(verifiedAt)&&verifiedAt>0&&now>=verifiedAt&&now-verifiedAt<FIELD_ACCESS_MS;
}

export function checkpointFromDisk(raw:string|null):AccessCheckpoint|null{
  if(!raw)return null;
  try{
    const value=JSON.parse(raw) as Partial<AccessCheckpoint>|null;
    // Old indexes have no verified timestamp. They cannot grant offline access.
    if(!value||!Number.isSafeInteger(value.verifiedAt)||typeof value.index?.cursor!=="string"||
       typeof value.index.scope!=="string"||!Array.isArray(value.index.missions)||!Array.isArray(value.index.unavailable))return null;
    return value as AccessCheckpoint;
  }catch{return null;}
}

export function isReloadable(entry:Entry){
  // Unknown/legacy entries, local edits and any upload receipt are never evicted.
  return Number.isSafeInteger(entry.cachedAt)&&!entry.job&&!entry.previous&&entry.controls.every(c=>c.photos.length===0);
}

export function hasNewCorrection(entry:Entry|undefined,mission:RemoteMission){
  return mission.status==="CORRECTION_REQUIRED"&&entry?.job?.state==="received"&&
    entry.job.missionId===mission.id&&entry.job.revision<mission.revision;
}

// Display already transmitted local photos without putting them into the next upload.
export function priorSubmission(entry:Entry):Submission|undefined{
  if(entry.job?.state!=="received")return entry.previous;
  const photos=new Map(Object.entries(entry.previous?.photos??{}));
  for(const control of entry.controls){
    if(control.photos.length)photos.set(control.code,[...(photos.get(control.code)??[]),...control.photos]);
  }
  return {receipt:entry.job,photos:Object.fromEntries(photos)};
}

/** A server refresh may replace an untouched download, never a working copy. */
export function needsDownload(entry: (Entry & {bundle:{mission:{revision:number}}})|undefined,revision:number,now:number){
  return !entry || (isReloadable(entry)&&(!hasUsableCopy(entry,now)||entry.bundle.mission.revision!==revision));
}

export function hasUsableCopy(entry:Entry,now:number){
  return !isReloadable(entry)||isFieldAccessCurrent(entry.cachedAt!,now);
}

export function pruneFieldCache<T extends Entry>(notebook:Record<string,T>,now:number,unavailable:readonly string[]=[],clear=false){
  const revoked=new Set(unavailable);
  const evict=Object.entries(notebook).filter(([id,entry])=>
    isReloadable(entry)&&(clear||revoked.has(id)||!hasUsableCopy(entry,now)));
  if(!evict.length)return notebook;
  const next={...notebook};
  for(const [id] of evict)delete next[id];
  return next;
}
