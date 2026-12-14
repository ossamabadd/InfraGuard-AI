import {File} from "expo-file-system";
import {photoUri} from "./media";
import {loadFieldBook,saveFieldBook} from "./storage";
import {portalApi} from "./portalSync";
import {SyncHttpError} from "./remoteOutbox";
import {type createFieldApi} from "./fieldApi";
import {emptyRepairs,mergeRepairs,runRepairs,type Work,type RepairBook} from "./repairQueue";

const key=(subject:string)=>"repairs:"+subject;
export async function loadRepairs(subject:string) {
  const raw=await loadFieldBook(key(subject));
  return raw?JSON.parse(raw) as RepairBook:emptyRepairs;
}
export const saveRepairs=(subject:string,book:RepairBook)=>saveFieldBook(key(subject),JSON.stringify(book));

export async function syncRepairs(session:ReturnType<typeof createFieldApi>,owner:string,
  local:RepairBook,signal:AbortSignal,save:(book:RepairBook)=>Promise<void>){
  async function request(path:string,init:RequestInit={}){
    const response=await session.fetcher(portalApi+"/api/v1/work"+path,{...init,signal});
    if(!response.ok)throw new SyncHttpError(response.status);
    return response;
  }
  const now=Date.now();
  const assigned=new Map<string,Work>();
  for(let offset=0;;offset+=100){
    const response=await request("?mine=true&limit=100&offset="+offset).catch(error=>{
      if(error instanceof SyncHttpError&&error.status===403)return null;
      throw error;
    });
    if(!response){
      await save(mergeRepairs(local,[],owner,0));
      return;
    }
    const rows=await response.json() as Work[];
    const before=assigned.size;
    for(const row of rows)assigned.set(row.id,row);
    if(rows.length<100)break;
    if(assigned.size===before)throw Error("Liste des réparations incomplète.");
  }
  if(signal.aborted)return;
  const book=mergeRepairs(local,[...assigned.values()],owner,now);
  await save(book);
  await runRepairs({book,owner,signal,save,transport:{
    advance:async(id,operation,status,note)=>{
      const result=await request("/"+id+"/transitions",{
        method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({operationId:operation.id,revision:operation.revision,status,note}),
      });
      return await result.json();
    },
    upload:async(id,proof)=>{
      const data=new FormData();
      const uri=await photoUri(proof.file).catch(()=>{throw new SyncHttpError(422);});
      data.append("photo",new File(uri));
      const result=await request("/"+id+"/proof/"+proof.id,{method:"PUT",body:data});
      if(result.status!==204)throw Error("Réception de la photo non confirmée.");
    },
  }});
}
