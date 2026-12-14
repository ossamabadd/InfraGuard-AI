import {canCorrect,SyncHttpError} from "./remoteOutbox.ts";

export type Work = {
  id:string;technicianId:string;equipmentName:string;siteName:string;priority:"LOW"|"MEDIUM"|"HIGH"|"CRITICAL";
  plannedFor?:string;instruction:string;status:"ASSIGNED"|"IN_PROGRESS"|"READY_FOR_REVIEW"|"CLOSED";
  revision:number;result?:string;
};
type Operation = {id:string;revision:number};
export type Repair = {
  work:Work;note:string;
  proof?:{id:string;file:string;width:number;height:number;received?:boolean};
  start?:Operation;finish?:Operation;issue?:string;
};
export type RepairBook = {verifiedAt:number;visible:string[];items:Record<string,Repair>};
export const emptyRepairs:RepairBook={verifiedAt:0,visible:[],items:{}};
export const repairPending=(row:Repair)=>!!(row.start||row.finish)&&!row.issue;
export const repairDone=(row:Repair)=>row.work.status==="CLOSED"||row.work.status==="READY_FOR_REVIEW";

export function submitRepair(row:Repair,newId:()=>string):Repair {
  if (repairDone(row)||row.finish||row.issue||(!row.start&&row.work.status!=="IN_PROGRESS"))
    throw Error("La réparation n’est pas en cours.");
  if (!row.note.trim()||!row.proof)throw Error("Ajoutez une photo et un compte rendu des travaux.");
  const revision=row.start?row.start.revision+1:row.work.revision;
  return {...row,note:row.note.trim(),finish:{id:newId(),revision}};
}

export function updateRepair(book:RepairBook,entry:Repair):RepairBook {
  return {...book,items:{...book.items,[entry.work.id]:entry}};
}

// A network request may finish after a technician has edited another report.
// Keep the newer book. Replaying the same operation IDs retrieves any lost receipts.
export function repairProgressWriter(snapshot:RepairBook,read:()=>RepairBook,save:(next:RepairBook)=>Promise<void>){
  let expected=snapshot;
  return async(next:RepairBook)=>{
    if(read()!==expected)throw Error("Le compte rendu a changé pendant la synchronisation.");
    expected=next;
    await save(next);
  };
}

// Never drop offline notes or proofs when a site is revoked. Only the newly
// checked IDs for this technician can appear on screen or enter the transport.
export function mergeRepairs(book:RepairBook,rows:Work[],owner:string,now:number):RepairBook {
  const items:Record<string,Repair>={};
  for(const [id,entry] of Object.entries(book.items)){
    if(entry.start||entry.finish||entry.note||entry.proof)items[id]=entry;
  }
  const visible=new Set<string>();
  for(const work of rows){
    if(work.technicianId!==owner)continue;
    visible.add(work.id);
    const former=items[work.id];
    items[work.id]=former?{...former,work}:{work,note:""};
  }
  return {items,visible:[...visible],verifiedAt:now};
}

type Receipt={status:Work["status"];revision:number};
type Transport={
  advance:(workId:string,operation:Operation,status:"IN_PROGRESS"|"READY_FOR_REVIEW",note?:string)=>Promise<Receipt>;
  upload:(workId:string,proof:NonNullable<Repair["proof"]>)=>Promise<void>;
};
export async function runRepairs(input:{
  book:RepairBook;owner:string;signal:AbortSignal;transport:Transport;save:(next:RepairBook)=>Promise<void>;
}){
  const {owner,signal,transport,save}=input;
  let book=input.book;
  async function commit(row:Repair){
    if(signal.aborted)throw Error("Synchronisation suspendue.");
    book=updateRepair(book,row);
    await save(book);
  }
  for(const id of book.visible){
    if(signal.aborted)break;
    let row=book.items[id];
    if(!row||row.work.id!==id||row.work.technicianId!==owner||!repairPending(row))continue;
    try{
      if(row.start){
        const receipt=await transport.advance(id,row.start,"IN_PROGRESS");
        if(receipt.status!=="IN_PROGRESS"||receipt.revision!==row.start.revision+1)
          throw Error("Démarrage non confirmé.");
        row={...row,work:row.work.revision>receipt.revision?row.work:{...row.work,...receipt},start:undefined};
        await commit(row);
      }
      if(!row.finish||!row.proof||signal.aborted)continue;
      if(!row.proof.received){
        await transport.upload(id,row.proof);
        row={...row,proof:{...row.proof,received:true}};
        await commit(row);
      }
      if(signal.aborted)break;
      const finish=row.finish!;
      const receipt=await transport.advance(id,finish,"READY_FOR_REVIEW",row.note);
      if(receipt.status!=="READY_FOR_REVIEW"||receipt.revision!==finish.revision+1)
        throw Error("Soumission des travaux non confirmée.");
      const work=row.work.revision>receipt.revision?row.work:{...row.work,...receipt,result:row.note};
      await commit({...row,work,finish:undefined});
    }catch(error){
      if(signal.aborted)break;
      if(!(error instanceof SyncHttpError)||(!canCorrect(error.status)&&error.status!==409))throw error;
      await commit({...row,issue:error.status===409?
        "Cette réparation a changé sur le portail. Actualisez avant de reprendre votre saisie.":
        "Envoi refusé. Vérifiez le compte rendu et la photo avant de réessayer."});
    }
  }
  return book;
}
