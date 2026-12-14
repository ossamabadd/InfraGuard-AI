import {useEffect, useRef, useState, type FormEvent} from "react";
import {memberLabel,type SiteMember} from "./api";
import {Icon, type IconName} from "./icons";
import {ProofPhoto} from "./proof-photo";
import {AnomalyPanel} from "./work";
import {PlannedDate,timeZone} from "./schedule";
import type {MapAsset} from "./supervision";

export type Mission = {id:string; siteId:string; siteName:string; equipmentId:string; equipmentName:string; inspectorId:string;
  dueAt:string; status:string; revision:number; checklistVersion:number; roundId?:string; roundName?:string;
  equipmentCode?:string; stopNumber?:number; inspectorName?:string};
export type Bundle = {mission:Mission; items:{code:string;label:string;required:boolean;photoRequired:boolean}[]};
export type Dossier = {revision:number; correctionReason?:string;
  observations:{item_code:string;answer:string;note:string;latitude?:number;longitude?:number;accuracy_m?:number}[];
  photos:{id:string;item_code:string;marks:{x:number;y:number}[]}[]};
export type Catalog = {
  sites:{id:string;name:string;region:string}[];
  equipment:MapAsset[];
  inspectors:SiteMember[];
  technicians:SiteMember[];
  checklists:{id:string;name:string;version:number}[];
};
export const names:Record<string,string> = {ASSIGNED:"Affectée",IN_PROGRESS:"En cours",PENDING_REVIEW:"En validation",
  CORRECTION_REQUIRED:"À corriger",APPROVED:"Approuvée",CANCELLED:"Annulée"};
const answers:Record<string,string> = {PASS:"Conforme",FAIL:"Défaut",NOT_APPLICABLE:"Sans objet"};
const date = new Intl.DateTimeFormat("fr-MA",{day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"});
export const short = (value:string)=>date.format(new Date(value));
const metrics: [string, string, IconName][] = [
  ["", "Toutes les missions", "grid"], ["IN_PROGRESS","En cours","time"],
  ["PENDING_REVIEW","À examiner","missions"], ["APPROVED","Approuvées","check"],
];

export function Overview({missions, status, choose}: {missions:Mission[];status:string;choose:(value:string)=>void}) {
  return <div className="metrics" role="group" aria-label="Filtrer les missions par statut">
    {metrics.map(([key,label,icon])=>{
      const count=key?missions.filter(m=>m.status===key).length:missions.length;
      return <button key={key} className="metric" data-state={key} aria-pressed={status===key} onClick={()=>choose(key)}>
        <span className="metric-icon"><Icon name={icon} size={20}/></span>
        <span><span>{label}</span><strong>{count}</strong></span>
      </button>;
    })}
  </div>;
}

export function Status({status}:{status:string}){
  return <span className="badge" data-state={status}>{names[status]||answers[status]||status}</span>;
}

export function MissionRow({mission:m,active,open}:{mission:Mission;active:boolean;open:()=>void}){
  return <li><button className="record" aria-pressed={active} onClick={open}>
    <span className="record-title"><strong>{m.equipmentName}</strong><Status status={m.status}/></span>
    <span className="record-meta"><span><Icon name="site" size={15}/>{m.siteName}</span>
      <time dateTime={m.dueAt}><Icon name="calendar" size={15}/>{short(m.dueAt)}</time>
    </span>
  </button></li>;
}

export function Empty({icon,title,body}: {icon:IconName;title:string;body:string}){
  return <div className="empty">
    <span className="symbol"><Icon name={icon} size={24}/></span>
    <h3>{title}</h3>
    <p className="meta">{body}</p>
  </div>;
}

export function Plan({catalog,site,onSite,submit,loading,close,issue}: {
  catalog:Catalog;site:string;onSite:(id:string)=>void;submit:(e:FormEvent<HTMLFormElement>)=>void;
  loading:boolean;close:()=>void;issue:string;
}) {
  const dialog=useRef<HTMLDialogElement>(null);
  const [stops,setStops]=useState<string[]>([]);
  const [query,setQuery]=useState("");
  // Keep a stable operation ID for retries when the response is lost.
  const [operationId]=useState(()=>crypto.randomUUID());
  useEffect(()=>{
    const el=dialog.current!;
    el.showModal();
    return ()=>el.close();
  },[]);
  const equipment=catalog.equipment.filter(s=>s.siteId===site);
  const matches=equipment.filter(item=>(item.code+" "+item.name).toLocaleLowerCase("fr").includes(query.toLocaleLowerCase("fr").trim()));
  const inspectors=catalog.inspectors.filter(s=>s.siteId===site);
  const stopNames=new Map(equipment.map(item=>[item.id,item.code+" · "+item.name]));
  function move(index:number,direction:-1|1){
    setStops(old=>{
      const next=[...old];
      const target=index+direction;
      if(target<0||target>=next.length)return old;
      [next[target],next[index]]=[next[index],next[target]];
      return next;
    });
  }
  return <dialog ref={dialog} className="plan-modal" aria-labelledby="plan-title" onCancel={e=>{e.preventDefault();if(!loading)close();}}>
    <form onSubmit={submit}>
      <div className="plan-heading flex items-center justify-between gap-2">
        <h2 id="plan-title">Planifier une tournée</h2>
        <button className="icon-only" type="button" aria-label="Fermer" disabled={loading} onClick={close}><Icon name="close"/></button>
      </div>
      {issue&&<p className="callout warning mx-4 mt-3" role="alert">{issue}</p>}
      <div className="plan-fields grid gap-4 sm:grid-cols-2" inert={loading}>
        {!catalog.sites.length&&<p className="callout sm:col-span-2">Aucun site disponible pour votre compte.</p>}
        <input name="operationId" type="hidden" value={operationId}/>
        <label className="sm:col-span-2">Nom de la tournée
          <input name="description" required maxLength={180} className="field" placeholder="Ex. Contrôle mensuel des appuis"/>
        </label>
        <label>Site<select className="field" required value={site} onChange={e=>{
          onSite(e.target.value);setStops([]);setQuery("");
        }}>
          <option value="">Choisir un site</option>{catalog.sites.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}
        </select></label>
        <label>Technicien<select key={"i"+site} name="inspector" className="field" required disabled={!site}>
          <option value="">Choisir un technicien</option>
          {inspectors.map(s=><option key={s.id} value={s.id} title={s.id}>{memberLabel(s)}</option>)}
        </select></label>
        {site&&(!inspectors.length||!equipment.length)&&<p className="callout warning sm:col-span-2">Ajoutez un équipement et un technicien au site avant de planifier.</p>}
        <label>Checklist<select className="field" name="checklist" required>
          <option value="">Choisir une checklist</option>
          {catalog.checklists.map(c=><option key={c.id+":"+c.version} value={c.id+":"+c.version}>{c.name} · v{c.version}</option>)}
        </select></label>
        <PlannedDate name="due"/>
        {!!equipment.length&&<fieldset className="sm:col-span-2">
          <legend className="mb-2">Équipements de la tournée <span className="total">{stops.length} / {equipment.length}</span></legend>
          <p className="meta mb-2">Sélectionnez les équipements dans l’ordre de passage.</p>
          {equipment.length>5&&<label className="search mb-2 block"><Icon name="search" size={17}/>
            <input type="search" aria-label="Rechercher un équipement" className="field" placeholder="Nom ou code" value={query} onChange={e=>setQuery(e.target.value)}/>
          </label>}
          <div className="max-h-48 overflow-auto rounded-xl border border-slate-200">
            {matches.map(item=>{
              const position=stops.indexOf(item.id);
              return <label key={item.id} className="flex min-h-11 cursor-pointer items-center gap-3 border-b border-slate-100 px-3 py-2 last:border-0 hover:bg-slate-50">
                <input type="checkbox" checked={position>=0} disabled={position<0&&stops.length>=100}
                  onChange={e=>setStops(e.target.checked?[...stops,item.id]:stops.filter(id=>id!==item.id))}/>
                <span className="min-w-0 grow wrap-anywhere">{item.code} · {item.name}</span>
                {position>=0&&<span className="step">{position+1}</span>}
              </label>;
            })}
            {!matches.length&&<p className="p-3 meta">Aucun équipement trouvé.</p>}
          </div>
          {stops.length===100&&<p className="meta mt-2">Limite de 100 équipements atteinte.</p>}
          {stops.length>1&&<details className="mt-3">
            <summary className="text-action">Modifier l’ordre de passage</summary>
            <ol aria-label="Ordre de passage" aria-live="polite" className="max-h-52 overflow-auto">
              {stops.map((id,i)=><li key={id} className="flex gap-2 items-center border-b border-slate-100 py-1">
                <span className="step">{i+1}</span>
                <span className="min-w-0 grow wrap-anywhere">{stopNames.get(id)}</span>
                <button className="icon-only" type="button" aria-label={"Avancer "+stopNames.get(id)}
                  disabled={loading||i===0} onClick={()=>move(i,-1)}>
                  <Icon name="next" className="-rotate-90" size={16}/>
                </button>
                <button className="icon-only" type="button" aria-label={"Reculer "+stopNames.get(id)}
                  disabled={loading||i===stops.length-1} onClick={()=>move(i,1)}>
                  <Icon name="next" className="rotate-90" size={16}/>
                </button>
              </li>)}
            </ol>
          </details>}
          {stops.map(id=><input key={id} name="equipment" type="hidden" value={id}/>)}
        </fieldset>}
      </div>
      <div className="plan-actions flex flex-wrap justify-end gap-2">
        <button type="button" className="subtle" disabled={loading} onClick={close}>Annuler</button>
        <button className="action" disabled={loading||!site||!stops.length||!inspectors.length}>
          <Icon name="calendar"/>Planifier la tournée
        </button>
      </div>
    </form>
  </dialog>;
}

export function Inspection({bundle,dossier,catalog,supervisor,loading,reason,setReason,review,download}:{
  bundle:Bundle;dossier:Dossier;catalog:Catalog;supervisor:boolean;loading:boolean;reason:string;
  setReason:(value:string)=>void;review:(action:"APPROVE"|"REQUEST_CORRECTION")=>void;download:()=>void;
}){
  const {mission,items}=bundle;
  const count=items.filter(item=>dossier.observations.some(o=>o.item_code===item.code)).length;
  return <>
    <div className="detail-heading">
      {mission.roundName&&mission.roundName!==mission.equipmentName&&<p className="meta mb-2">{mission.roundName} · Étape {mission.stopNumber}</p>}
      <div className="record-title"><h2>{mission.equipmentName}</h2><Status status={mission.status}/></div>
      <div className="record-meta">
        <span><Icon name="site" size={16}/>{mission.siteName}</span>
        {mission.inspectorName&&<span><Icon name="person" size={16}/>{mission.inspectorName}</span>}
        <time dateTime={mission.dueAt}><Icon name="calendar" size={16}/>Échéance le {short(mission.dueAt)} {timeZone(mission.dueAt)}</time>
      </div>
    </div>
    {dossier.correctionReason&&<p className="callout warning">{dossier.correctionReason}</p>}
    <div className="progress-title"><h3>Checklist v{mission.checklistVersion}</h3><span>{count} / {items.length} contrôles</span></div>
    <progress aria-label="Contrôles renseignés" max={items.length||1} value={count}/>
    <ol className="controls">
      {items.map((item,index)=>{
        const obs=dossier.observations.find(o=>o.item_code===item.code);
        const photos=dossier.photos.filter(photo=>photo.item_code===item.code);
        return <li key={item.code}>
          <span className="step">{String(index+1).padStart(2,"0")}</span>
          <div className="min-w-0 grow">
            <div className="record-title">
              <h4>{item.label}</h4>
              {obs?<Status status={obs.answer}/>:<span className="meta">Non renseigné</span>}
            </div>
            {obs?.note&&<p className="meta mt-1 whitespace-pre-wrap">{obs.note}</p>}
            {obs?.latitude!=null&&obs.longitude!=null&&<p className="meta mt-1">GPS · {obs.latitude}°, {obs.longitude}°
              {obs.accuracy_m!=null&&" · ± "+obs.accuracy_m+" m"}</p>}
            {!!photos.length&&<div className="mt-3 grid gap-2 sm:grid-cols-2">{photos.map(photo=>
              <ProofPhoto key={photo.id} path={"/missions/"+mission.id+"/inspection/photos/"+photo.id} marks={photo.marks}/>)}</div>}
          </div>
        </li>;
      })}
    </ol>
    {mission.status==="APPROVED"&&<button className="subtle mt-4" onClick={download}><Icon name="download"/>Télécharger le rapport PDF</button>}
    {supervisor&&mission.status==="APPROVED"&&<AnomalyPanel key={mission.id} mission={mission.id} site={mission.siteId}
      defects={items.filter(i=>dossier.observations.some(o=>o.item_code===i.code&&o.answer==="FAIL"))} technicians={catalog.technicians}/>}
    {supervisor&&mission.status==="PENDING_REVIEW"&&<div className="review">
      <label htmlFor="reason">Motif de correction</label>
      <textarea id="reason" className="field" value={reason} rows={2} maxLength={2000}
        placeholder="Obligatoire pour demander une correction" onChange={e=>setReason(e.target.value)}/>
      <div className="flex flex-wrap gap-2">
        <button className="action" disabled={loading} onClick={()=>review("APPROVE")}><Icon name="check"/>Approuver</button>
        <button className="subtle" disabled={loading||!reason.trim()} onClick={()=>review("REQUEST_CORRECTION")}>Demander une correction</button>
      </div>
    </div>}
  </>;
}
