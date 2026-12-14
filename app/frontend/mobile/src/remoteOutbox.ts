/**
 * Durable queue for the connected field app. Transport and persistence are injected;
 * the local-only Expo notebook never acquires server authorization from this module.
 */
export type Marks = { x: number; y: number };
export type Location = { latitude: number; longitude: number; accuracy: number | null; measuredAt: string };
export type FieldAnswer = "PASS" | "FAIL" | "NOT_APPLICABLE";
export type FieldControl = { code: string; answer?: FieldAnswer; note: string; position?: Location;
  photos: { fileKey: string; name: string; marks: Marks[]; width?: number; height?: number }[] };

type Action = { type: "start" | "submit"; id: string };
type Observation = { type: "observe"; id: string; code: string; answer: FieldAnswer; note: string; position?: Location };
type Photo = { type: "photo"; id: string; photoId: string; code: string; fileKey: string; name: string; marks: Marks[] };
export type Step = Action | Observation | Photo;
export type Job = { missionId: string; owner: string; revision: number; steps: Step[];
  state: "queued" | "conflict" | "received"; failedStatus?: number };
export type SendStep = (missionId: string, revision: number, step: Step) => Promise<number>;
const uuid = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;

export function prepareJob(input: { missionId: string; owner: string; baseRevision: number;
    remoteStatus: "ASSIGNED" | "IN_PROGRESS" | "CORRECTION_REQUIRED"; controls: FieldControl[] },
    newId: () => string): Job {
  if (!uuid.test(input.missionId) || !uuid.test(input.owner)
      || !Number.isSafeInteger(input.baseRevision) || input.baseRevision < 0) throw new Error("Invalid mission identity or revision");
  const steps: Step[] = [];
  if (input.remoteStatus !== "IN_PROGRESS") steps.push({type:"start",id:newId()});
  for (const control of input.controls) {
    if (!control.code || control.code.length>64) throw new Error("Invalid checklist code");
    if (control.answer) steps.push({type:"observe",id:newId(),code:control.code,
      answer:control.answer,note:control.note,position:control.position ? {...control.position}:undefined});
    for (const photo of control.photos) {
      if (!photo.fileKey) throw new Error("Photo file missing");
      steps.push({type:"photo",id:newId(),photoId:newId(),code:control.code,
        fileKey:photo.fileKey,name:photo.name,marks:photo.marks.map(mark=>({...mark}))});
    }
  }
  steps.push({type:"submit",id:newId()});
  const keys=steps.flatMap(step=>step.type==="photo"?[step.id,step.photoId]:[step.id]);
  if(keys.some(key=>!uuid.test(key))||new Set(keys).size!==keys.length) throw new Error("Invalid operation IDs");
  return {missionId:input.missionId,owner:input.owner,revision:input.baseRevision,steps,state:"queued"};
}

export class SyncHttpError extends Error {
  readonly status: number;
  constructor(status:number){
    super(status===401?"Session expirée. Reconnectez votre compte.":status===403?"Accès refusé pour ce compte.":
      status===404?"Dossier introuvable. Actualisez les tournées.":"Le portail a refusé l’envoi ("+status+").");
    this.status=status;
  }
}

export const canCorrect=(status?:number)=>status===400||status===413||status===415||status===422;

/** Send one immutable operation at a time. Persist the original job before calling run. */
export async function runJob(initial:Job, authenticatedSubject:string, send:SendStep, save:(job:Job)=>Promise<void>):Promise<Job>{
  if (initial.owner!==authenticatedSubject) throw new Error("The job belongs to another inspector");
  if (initial.state!=="queued") return initial;
  if (initial.steps.at(-1)?.type!=="submit") throw new Error("Incomplete job");
  let job=initial;
  while(job.steps.length){
    const step=job.steps[0];
    let revision:number;
    try { revision=await send(job.missionId,job.revision,step); }
    catch(error) {
      if(error instanceof SyncHttpError && (error.status===409||canCorrect(error.status))){
        const conflict:Job={...job,state:"conflict",failedStatus:error.status};
        await save(conflict);
        return conflict;
      }
      // Keep the last durable state unchanged on connection/auth/storage failure.
      throw error;
    }
    if (!Number.isSafeInteger(revision) || revision!==job.revision+1) throw new Error("Invalid operation receipt");
    const next: Job={...job,revision,steps:job.steps.slice(1),state:step.type==="submit"?"received":"queued"};
    await save(next);
    job=next;
  }
  return job;
}

export type RecoverySnapshot = {missionId:string; revision:number; status:string;
  correctionReason?:string|null;
  observations:{item_code:string;answer:FieldAnswer;note:string;latitude?:number|null;longitude?:number|null;accuracy_m?:number|null;measured_at?:string|null}[];
  photos:{id:string;item_code:string}[]};
export type RecoveryChoices=Record<string,"local"|"server">;
type RemoteObservation={answer:FieldAnswer;note:string;position?:Location};
export type DraftBaseline=Record<string,RemoteObservation&{photoCount:number}>;
export function fromFieldSnapshot(items:{code:string}[], snapshot:RecoverySnapshot, pending?:Job) {
  const baseline:DraftBaseline=Object.create(null);
  const stored=new Set(snapshot.photos.map(p=>p.id));
  const controls:FieldControl[]=items.map(({code})=>{
    const remote=snapshot.observations.find(o=>o.item_code===code);
    const photos=snapshot.photos.filter(p=>p.item_code===code).length;
    const position=remote?.latitude!=null&&remote.longitude!=null&&remote.measured_at?
      {latitude:remote.latitude,longitude:remote.longitude,accuracy:remote.accuracy_m??null,measuredAt:remote.measured_at}:undefined;
    if(remote)baseline[code]={answer:remote.answer,note:remote.note,position,photoCount:photos};
    const initial:FieldControl={code,answer:remote?.answer,note:remote?.note??"",position,photos:[]};
    // A validation rejection retains any local data that was not already accepted by the server.
    for(const step of pending?.steps??[]){
      if(step.type==="observe"&&step.code===code)Object.assign(initial,{answer:step.answer,note:step.note,position:step.position});
      if(step.type==="photo"&&step.code===code&&!stored.has(step.photoId))
        initial.photos.push({fileKey:step.fileKey,name:step.name,marks:step.marks});
    }
    return initial;
  });
  const photoCounts=Object.fromEntries(items.map(({code})=>[code,snapshot.photos.filter(p=>p.item_code===code).length]));
  return {controls,baseline,photoCounts};
}

/** Reflect the resolved operations in the read-only notebook, including answers
 * accepted on another device. Photo uploads are independent of the answer choice. */
export function resolvedDraft(local:FieldControl[], snapshot:RecoverySnapshot, job:Job) {
  const draft=fromFieldSnapshot(local,snapshot,job);
  const controls=draft.controls.map((control,index)=>({...control,photos:local[index].photos}));
  return {...draft,controls};
}

export function changesForUpload(controls:FieldControl[], baseline?:DraftBaseline) {
  return controls.map(control=>{
    const prior=baseline&&Object.hasOwn(baseline,control.code)?baseline[control.code]:undefined;
    if(!prior||control.answer!==prior.answer||control.note!==prior.note||
        JSON.stringify(control.position)!==JSON.stringify(prior.position))return control;
    return {...control,answer:undefined};
  });
}



export function recover409(job:Job, authenticatedSubject:string, remote:RecoverySnapshot,
  choices:RecoveryChoices, newId:()=>string):Job {
  if(job.owner!==authenticatedSubject||job.missionId!==remote.missionId)
    throw new Error("Le dossier appartient à un autre inspecteur ou à une autre mission.");
  if(job.state!=="conflict"||(job.failedStatus!==409&&!canCorrect(job.failedStatus))||!Number.isSafeInteger(remote.revision)
      ||remote.revision<=job.revision||!["ASSIGNED","IN_PROGRESS","CORRECTION_REQUIRED"].includes(remote.status))
    throw new Error("La version serveur ne peut pas recevoir les modifications restantes.");
  const serverCodes=new Set(remote.observations.map(o=>o.item_code));
  const serverPhotos=new Set(remote.photos.map(p=>p.id));
  const steps:Step[]=[];
  if(remote.status!=="IN_PROGRESS")steps.push({type:"start",id:newId()});
  for(const step of job.steps){
    if(step.type==="observe"){
      if(serverCodes.has(step.code)){
        if(!Object.hasOwn(choices,step.code)||(choices[step.code]!=="local"&&choices[step.code]!=="server"))
          throw new Error("Choisissez la réponse à conserver pour le contrôle "+step.code+".");
        if(choices[step.code]==="server")continue;
      }
      steps.push({...step,id:newId()});
    }else if(step.type==="photo"&&!serverPhotos.has(step.photoId)){
      // A previous photo session is locked to its original base revision. Use a new transfer ID.
      steps.push({...step,id:newId(),photoId:newId()});
    }
  }
  steps.push({type:"submit",id:newId()});
  const nextIds=steps.flatMap(s=>s.type==="photo"?[s.id,s.photoId]:[s.id]);
  const oldIds=new Set(job.steps.flatMap(s=>s.type==="photo"?[s.id,s.photoId]:[s.id]));
  if(nextIds.some(k=>!uuid.test(k)||oldIds.has(k))||new Set(nextIds).size!==nextIds.length)
    throw new Error("Identifiants de reprise invalides.");
  return {...job,steps,revision:remote.revision,state:"queued",failedStatus:undefined};
}


type Transport = { baseUrl:string; token:()=>Promise<string>; photoFile?:(step:Photo)=>Promise<Blob>; photoBase64?:(step:Photo)=>Promise<string>; photoDigest?:(base64:string)=>Promise<string>;
  fetcher?:typeof fetch; allowLoopbackHttp?:boolean };

export function httpSend(transport:Transport):SendStep{
  const endpoint=new URL(transport.baseUrl);
  const loopback=["localhost","127.0.0.1","[::1]"].includes(endpoint.hostname);
  if((endpoint.protocol!=="https:"&&!(transport.allowLoopbackHttp&&loopback&&endpoint.protocol==="http:"))
      ||endpoint.username||endpoint.password||endpoint.search||endpoint.hash){
    throw new Error("InfraGuard API requires an HTTPS origin");
  }
  const fetcher=transport.fetcher??fetch;
  const base=endpoint.href.replace(/\/+$/,"")+"/api/v1/missions/";
  return async(missionId,baseRevision,step)=>{
    if(!uuid.test(missionId)) throw new Error("Invalid mission");
    const path=base+missionId;
    const body={operationId:step.id,baseRevision};
    const token=await transport.token();
    if(!token) throw new Error("Authentication required");
    const headers=new Headers({Authorization:"Bearer "+token});
    let url:string,method:string,request:BodyInit;
    if(step.type==="photo"){
      url=path+"/inspection/observations/"+encodeURIComponent(step.code)+"/photos/"+step.photoId;
      method="PUT";
      if(transport.photoBase64 && transport.photoDigest){
        const encoded=await transport.photoBase64(step);
        if(!encoded||encoded.length>2796204)throw new Error("La photo dépasse la limite d’envoi.");
        const pieces=encoded.match(/.{1,262144}/g)??[];
        const endpoint=path+"/inspection/photo-transfers/"+step.photoId;
        headers.set("Content-Type","application/json");
        const json=async(url:string,method:string,payload?:unknown)=>{
          const response=await fetcher(url,{method,headers,body:payload===undefined?undefined:JSON.stringify(payload),redirect:"error"});
          if(!response.ok)throw new SyncHttpError(response.status);
          return response.status===204?null:await response.json();
        };
        const progress=await json(endpoint,"PUT",{...body,code:step.code,partCount:pieces.length,
          marks:step.marks,expectedDigest:await transport.photoDigest(encoded)});
        if(Number.isSafeInteger(progress.completedRevision))return progress.completedRevision;
        const received=new Set<number>(progress.received);
        for(let i=0;i<pieces.length;i++){
          if(!received.has(i))await json(endpoint+"/parts/"+i,"PUT",{base64:pieces[i]});
        }
        const receipt=await json(endpoint+"/complete","POST");
        return receipt.revision;
      }

      if(transport.photoBase64){
        headers.set("Content-Type","application/json");
        request=JSON.stringify({...body,marks:step.marks,base64:await transport.photoBase64(step)});
      }else{
      if(!transport.photoFile) throw new Error("Photo transport not configured");
      const form=new FormData();
      form.append("metadata",new Blob([JSON.stringify({...body,marks:step.marks})],{type:"application/json"}),"metadata.json");
      form.append("photo",await transport.photoFile(step),step.name);
      request=form;
      }
    }else{
      headers.set("Content-Type","application/json");
      if(step.type==="observe"){
        url=path+"/inspection/observations/"+encodeURIComponent(step.code); method="PUT";
        request=JSON.stringify({...body,answer:step.answer,note:step.note,position:step.position});
      } else {
        url=path+(step.type==="start"?"/transitions":"/inspection/transitions"); method="POST";
        request=JSON.stringify({...body,action:step.type==="start"?"START":"SUBMIT"});
      }
    }
    const response=await fetcher(url,{method,headers,body:request,redirect:"error"});
    if(!response.ok) throw new SyncHttpError(response.status);
    const data=await response.json();
    if (step.type==="submit"&&data.state?.status!=="PENDING_REVIEW") throw new Error("Submission not confirmed by server");
    return step.type==="observe"||step.type==="photo"?data.revision:data.state?.revision;
  };
}
