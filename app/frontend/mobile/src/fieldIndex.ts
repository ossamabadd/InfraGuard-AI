export type RemoteStatus="ASSIGNED"|"IN_PROGRESS"|"CORRECTION_REQUIRED"|"PENDING_REVIEW"|"APPROVED"|"CANCELLED";
export type RemoteMission={id:string;equipmentName:string;siteName:string;status:RemoteStatus;revision:number;checklistVersion:number;dueAt:string;
  roundId?:string;roundName?:string;stopNumber?:number;equipmentCode?:string};
export type FieldIndex={cursor:string;scope:string;missions:RemoteMission[];unavailable:string[]};
export type PullInput={after:string;scope:string;knownIds:string[]};
export type PullBatch=FieldIndex&{reset:boolean;hasMore:boolean};
export const emptyIndex:FieldIndex={cursor:"0",scope:"",missions:[],unavailable:[]};

export const isActionable=(mission:RemoteMission)=>
  mission.status==="ASSIGNED"||mission.status==="IN_PROGRESS"||mission.status==="CORRECTION_REQUIRED";

/** The stored order must survive an offline restart, even when several sites have the same name. */
export function groupFieldRounds(missions:Iterable<RemoteMission>) {
  const groups=new Map<string,RemoteMission[]>();
  for(const mission of missions) {
    const id=mission.roundId||mission.id;
    if(!groups.has(id))groups.set(id,[]);
    groups.get(id)!.push(mission);
  }
  return Array.from(groups,([id,stops])=>{
    stops.sort((a,b)=>(a.stopNumber??0)-(b.stopNumber??0));
    const {siteName,dueAt,roundName,equipmentName}=stops[0];
    return {id,name:roundName||equipmentName,siteName,dueAt,stops,remaining:stops.filter(isActionable).length};
  }).sort((a,b)=>Number(!a.remaining)-Number(!b.remaining)||
    (a.remaining?1:-1)*(Date.parse(a.dueAt)-Date.parse(b.dueAt)));
}

/** Fetch a complete delta before saving the next checkpoint. Known IDs are rechecked even on an empty delta. */
export async function pullFieldIndex(old:FieldIndex, drafts:string[], post:(data:PullInput)=>Promise<PullBatch>):Promise<FieldIndex>{
  const known=[...new Set([...old.missions.map(m=>m.id),...drafts])];
  for(let attempt=0;attempt<2;attempt++){
    let cursor=old.cursor, scope=old.scope, page=0, changed=false;
    let missions=new Map(old.missions.map(m=>[m.id,m]));
    const unavailable=new Set(old.unavailable.filter(id=>known.includes(id)));
    const groups:string[][]=[];
    for(let i=0;i<known.length;i+=256)groups.push(known.slice(i,i+256));
    do{
      if(page>=1000)throw new Error("Trop de pages de synchronisation.");
      const group=groups.shift()??[];
      const batch=await post({after:cursor,scope,knownIds:group});
      if(page>0&&(batch.scope!==scope||batch.reset)){changed=true;break;}
      if(batch.reset){missions=new Map();unavailable.clear();}
      // A fresh check can restore a previously revoked assignment.
      for(const id of group)unavailable.delete(id);
      for(const id of batch.unavailable){unavailable.add(id);missions.delete(id);}
      for(const mission of batch.missions){unavailable.delete(mission.id);missions.set(mission.id,mission);}
      if(batch.hasMore&&batch.cursor===cursor&&!batch.reset)throw new Error("Le curseur n’avance pas.");
      cursor=batch.cursor;scope=batch.scope;page++;
      if(!batch.hasMore&&groups.length===0){
        return {cursor,scope,missions:[...missions.values()].sort((a,b)=>b.dueAt.localeCompare(a.dueAt)),unavailable:[...unavailable]};
      }
    }while(true);
    if(!changed)break;
  }
  throw new Error("Vos droits ont changé pendant la synchronisation. Réessayez.");
}
