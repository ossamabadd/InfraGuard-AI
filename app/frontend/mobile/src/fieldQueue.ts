import {runJob, type Job, type SendStep} from "./remoteOutbox.ts";
import type {FieldIndex} from "./fieldIndex";
import {repairPending,type RepairBook} from "./repairQueue.ts";

export type FieldLink = {api:string;issuer:string;subject:string;refresh:string};
type Book = Record<string,{job?:Job}>;

/** This credential is separate from the local unlock grant and is never part of the SQLite snapshots. */
export function parseFieldLink(raw:string|null, scope:Pick<FieldLink,"api"|"issuer">):FieldLink|undefined {
  if (!raw || !scope.api || !scope.issuer) return;
  try {
    const value = JSON.parse(raw);
    if (value?.api !== scope.api || value.issuer !== scope.issuer ||
        typeof value.subject !== "string" || !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(value.subject) ||
        typeof value.refresh !== "string" || !value.refresh) return;
    return {...scope, subject:value.subject, refresh:value.refresh};
  } catch { return; }
}

export function fieldJobs(book:Book, owner:string) {
  return Object.entries(book).flatMap(([id, {job}]) =>
    job?.state === "queued" && job.owner === owner && job.missionId === id ? [job] : []);
}

/** The locked screen can describe delivery without revealing assignments or account data. */
export function savedQueueState(book:Book,repairs:RepairBook,owner:string) {
  const work=Object.values(repairs.items).filter(row=>row.work.technicianId===owner);
  if(fieldJobs(book,owner).length||work.some(repairPending))return "queued";
  if(work.some(row=>row.issue)||Object.entries(book).some(([id,{job}])=>
    job?.missionId===id&&job.owner===owner&&job.state==="conflict"))return "review";
  return "clear";
}

/** Only replay operations after a full round of server-side assignment checks. */
export async function runFieldQueue(input:{
  jobs:Job[];owner:string;index:FieldIndex;signal:AbortSignal;send:SendStep;
  save:(job:Job)=>Promise<void>;onResult?:(job:Job)=>void;
}) {
  const {jobs, owner, index, signal, send, save} = input;
  const allowed = new Set(index.missions.map(m=>m.id));
  for (const id of index.unavailable) allowed.delete(id);
  for (const job of jobs) {
    if (signal.aborted) return;
    if (job.owner !== owner || !allowed.has(job.missionId)) continue;
    const result = await runJob(job, owner, send, async next=>{
      if (signal.aborted) throw Error("Synchronisation suspendue.");
      await save(next);
    });
    if (!signal.aborted) input.onResult?.(result);
  }
}
