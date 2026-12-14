import {useEffect,useMemo,useState} from "react";
import {request} from "./api";
import {landPath} from "./land";
import {Icon} from "./icons";

type Site={id:string;name:string;region:string};
export type MapAsset={id:string;siteId:string;code:string;name:string;latitude?:number|null;longitude?:number|null};
type Located=MapAsset&{latitude:number;longitude:number};
type Kind="INSPECTION_REVIEW"|"MISSION_OVERDUE"|"WORK_REVIEW"|"HIGH_ANOMALY"|"ANOMALY_REVIEW";
type Alert={key:string;missionId:string;siteId:string;siteName:string;equipmentName:string;kind:Kind;occurredAt:string};
const labels:Record<Kind,string>={INSPECTION_REVIEW:"Inspection à valider",MISSION_OVERDUE:"Mission en retard",
  WORK_REVIEW:"Réparation à vérifier",HIGH_ANOMALY:"Anomalie prioritaire",ANOMALY_REVIEW:"Anomalie à examiner"};
const formats=new Intl.NumberFormat("fr-MA",{maximumFractionDigits:5});
const date=new Intl.DateTimeFormat("fr-MA",{dateStyle:"medium",timeStyle:"short"});
function hasPosition(a:MapAsset):a is Located {
  return typeof a.latitude==="number"&&typeof a.longitude==="number"&&Number.isFinite(a.latitude)&&
    Number.isFinite(a.longitude)&&Math.abs(a.latitude)<=90&&Math.abs(a.longitude)<=180;
}
function bounds(items:Located[],regional:boolean,detail?:Located){
  if(detail)return [detail.longitude+179.995,89.995-detail.latitude,.01,.01];
  if(!items.length)return [0,0,360,180];
  const xs=items.map(a=>a.longitude+180),ys=items.map(a=>90-a.latitude);
  const lx=Math.min(...xs),rx=Math.max(...xs),ty=Math.min(...ys),by=Math.max(...ys);
  const overview=regional||(rx===lx&&ty===by);
  const w=Math.min(360,Math.max(overview?20:.015,(rx-lx)*1.35));
  const h=Math.min(180,Math.max(overview?14:.015,(by-ty)*1.35));
  return [Math.max(0,Math.min(360-w,(lx+rx-w)/2)),Math.max(0,Math.min(180-h,(ty+by-h)/2)),w,h];
}

export function AssetMap({sites,equipment,onOpen}:{sites:Site[];equipment:MapAsset[];onOpen:(asset:MapAsset)=>void}){
  const [site,setSite]=useState(""),[selected,setSelected]=useState(""),[focus,setFocus]=useState(false);
  const [regional,setRegional]=useState(false);
  const shown=equipment.filter(a=>!site||a.siteId===site);
  const located=shown.filter(hasPosition);
  const asset=shown.find(a=>a.id===selected);
  const detail=asset&&hasPosition(asset)&&focus?asset:undefined;
  const view=bounds(located,regional,detail);
  const span=Math.max(view[2],view[3]);
  const radius=span/55;
  const step=10**Math.floor(Math.log10(span/3));
  const markers=located.slice().sort((a,b)=>Number(a.id===selected)-Number(b.id===selected));
  return <section className="panel mb-5" aria-labelledby="asset-map-title">
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div><h2 id="asset-map-title">Localisation <span className="total">{shown.length}</span></h2>
        <p className="meta">{located.length} sur la carte · {shown.length-located.length} sans coordonnées</p></div>
      <label>Site<select className="field" value={site} onChange={e=>{setSite(e.target.value);setSelected("");setFocus(false);setRegional(false);}}>
        <option value="">Tous mes sites</option>{sites.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}
      </select></label>
    </div>
    <div className="grid min-w-0 gap-4 lg:grid-cols-[2fr_1fr]">
      <figure className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-slate-200 bg-[#dfedf3]">
        <svg role="img" aria-label="Emplacements des équipements. La liste permet de sélectionner chaque emplacement."
          className="h-64 w-full grow sm:h-80" viewBox={view.join(" ")} preserveAspectRatio="xMidYMid meet">
          {span>=4 ? <path d={landPath} fill="#f5f5e9" stroke="#9db8ad" strokeWidth=".6" vectorEffect="non-scaling-stroke" fillRule="evenodd"/> :
            <g>
              <defs>
                <pattern id="grid" width={step} height={step} patternUnits="userSpaceOnUse">
                  <rect width={step} height={step} fill="#e7f2f2" stroke="#c4dadd" strokeWidth={span/600}/>
                </pattern>
              </defs>
              <rect width="360" height="180" fill="url(#grid)"/>
            </g>}
          {markers.map(a=><g key={a.id} transform={`translate(${a.longitude+180} ${90-a.latitude})`}
            style={{cursor:"pointer"}} onClick={()=>{setSelected(a.id);setFocus(false);}}>
            <title>{a.code+" · "+a.name}</title>
            <circle r={radius*2.3} fill={a.id===selected?"#f36e3740":"transparent"}/>
            <circle r={a.id===selected?radius*1.55:radius} fill={a.id===selected?"#d34e15":"#086366"}
              stroke="white" strokeWidth="1.8" vectorEffect="non-scaling-stroke"/>
          </g>)}
        </svg>
        <figcaption className="flex flex-wrap items-center justify-between gap-1 bg-slate-50 px-3 py-2 text-xs text-slate-600">
          <span>{span>=4?"Fond local Natural Earth":"Grille GPS · Pas de "+formats.format(step)+"°"}</span>
          {(located.length>1||detail)&&<button type="button" className="text-action"
            onClick={()=>{setRegional(!regional&&!detail);setFocus(false);}}>
            <Icon name="expand" size={16}/>{regional||detail?"Ajuster aux équipements":"Vue régionale"}
          </button>}
        </figcaption>
      </figure>
      <div className="grid min-w-0 content-start gap-3">
        <ul aria-label="Équipements visibles" className="grid max-h-44 gap-1 overflow-y-auto">
          {shown.map(a=><li key={a.id}><button type="button" className="subtle w-full justify-start text-left" aria-pressed={selected===a.id}
            onClick={()=>{setSelected(a.id);setFocus(false);}}>{a.code} · {a.name}{hasPosition(a)?"":" · Sans coordonnées"}</button></li>)}
        </ul>
        {!shown.length&&<p className="meta">Aucun équipement à afficher pour ce site.</p>}
        {asset&&<div className="grid gap-2 rounded-xl border border-slate-200 p-3">
          <h3>{asset.code} · {asset.name}</h3>
          {hasPosition(asset)?<><p className="meta">{formats.format(asset.latitude)}° · {formats.format(asset.longitude)}°</p>
            <button type="button" className="subtle justify-self-start" onClick={()=>setFocus(!focus)}>{focus?"Revenir à la vue d’ensemble":"Centrer sur cet équipement"}</button></>:null}
          <button type="button" className="action justify-self-start" onClick={()=>onOpen(asset)}>Voir les missions de cet équipement</button>
        </div>}
      </div>
    </div>
  </section>;
}
function isAlertList(value:unknown):value is Alert[]{
  return Array.isArray(value)&&value.length<=100&&value.every(a=>a&&typeof a.key==="string"&&typeof a.missionId==="string"
    &&typeof a.siteId==="string"&&typeof a.siteName==="string"&&typeof a.equipmentName==="string"
    &&typeof a.kind==="string"&&Object.hasOwn(labels,a.kind)&&typeof a.occurredAt==="string"&&Number.isFinite(Date.parse(a.occurredAt)));
}

type FeedMode="connecting"|"live"|"polling"|"unavailable";
export function useSupervisorAlerts(enabled:boolean){
  const [alerts,setAlerts]=useState<Alert[]>([]);
  const [mode,setMode]=useState<FeedMode>("connecting");
  useEffect(()=>{
    if(!enabled){setAlerts([]);setMode("connecting");return;}
    const controller=new AbortController();
    let ws:WebSocket|undefined, tick:number|undefined, pending=false, live=false, retry=0, lastMessage=0;
    const signal=controller.signal;
    const fallback=async()=>{
      if(signal.aborted||live||pending)return;
      pending=true;
      try {
        const data=await request<unknown>("/supervision/alerts",{signal});
        if(!signal.aborted&&!live&&isAlertList(data)){setAlerts(data);setMode("polling");}
      }catch {if(!signal.aborted&&!live){setAlerts([]);setMode("unavailable");}}
      finally{pending=false;}
    };
    const reconnect=()=>{
      if(signal.aborted||tick!==undefined)return;
      tick=window.setTimeout(()=>{tick=undefined;void start();},Math.min(30_000,2000*2**Math.min(retry++,4)));
      void fallback();
    };
    const start=async()=>{
      if(signal.aborted)return;
      if(location.protocol!=="https:"&&!["localhost","127.0.0.1","[::1]"].includes(location.hostname)){void fallback();return;}
      try{
        const grant=await request<{ticket:string}>("/supervision/alerts/ticket",{method:"POST",signal});
        if(signal.aborted)return;
        const url=new URL("/api/v1/supervision/alerts/live",location.origin);
        url.protocol=location.protocol==="https:"?"wss:":"ws:";
        const connection=new WebSocket(url);
        ws=connection;lastMessage=Date.now();
        connection.onopen=()=>{if(!signal.aborted)connection.send(grant.ticket);};
        connection.onmessage=event=>{
          if(signal.aborted)return;
          lastMessage=Date.now();
          if(event.data==="heartbeat")return;
          try{
            const data:unknown=JSON.parse(event.data);
            if(isAlertList(data)){live=true;retry=0;setAlerts(data);setMode("live");}
            else connection.close();
          }catch{connection.close();}
        };
        connection.onclose=()=>{if(signal.aborted)return;live=false;reconnect();};
        connection.onerror=()=>connection.close();
      }catch {reconnect();}
    };
    const interval=window.setInterval(()=>{
      if(ws&&Date.now()-lastMessage>17_000&&ws.readyState<=WebSocket.OPEN)ws.close();
      void fallback();
    },15_000);
    void fallback();void start();
    return ()=>{controller.abort();window.clearInterval(interval);window.clearTimeout(tick);ws?.close();};
  },[enabled]);
  return {alerts,mode};
}

export function Alerts({feed,openMission,openWork}:{feed:ReturnType<typeof useSupervisorAlerts>;openMission:(id:string)=>void;openWork:(id:string)=>void}){
  const {alerts,mode}=feed;
  const [site,setSite]=useState("");
  const sites=useMemo(()=>Array.from(new Map(alerts.map(a=>[a.siteId,a.siteName]))),[alerts]);
  const currentSite=sites.length>1&&sites.some(([id])=>id===site)?site:"";
  const shown=alerts.filter(a=>!currentSite||currentSite===a.siteId);
  return <section className="panel mb-5 grid gap-3" aria-labelledby="live-alerts-title">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div><h2 id="live-alerts-title" className="text-xl font-semibold">Alertes de supervision</h2>
        <p role="status" className="meta">{mode==="live"?"En direct":mode==="polling"?"Actualisation périodique":mode==="connecting"?"Connexion en cours":"Service indisponible"} · {shown.length} {shown.length>1?"alertes":"alerte"}</p></div>
      {sites.length>1?<label>Site des alertes<select className="field" value={currentSite} onChange={e=>setSite(e.target.value)}>
        <option value="">Tous mes sites</option>{sites.map(([id,name])=><option value={id} key={id}>{name}</option>)}
      </select></label>:null}
    </div>
    {!shown.length&&mode!=="unavailable"&&<p className="meta">Aucune alerte active.</p>}
    <ul className="grid gap-2 sm:grid-cols-2">{shown.map(a=><li key={a.key} className="rounded-xl border border-slate-200 p-3">
      <p className="font-medium">{labels[a.kind]}</p><p className="meta">{a.siteName} · {a.equipmentName}</p>
      <p className="meta"><time dateTime={a.occurredAt}>{date.format(new Date(a.occurredAt))}</time></p>
      <button type="button" className="subtle mt-2" onClick={()=>a.kind==="WORK_REVIEW"?openWork(a.key.slice("work:".length)):openMission(a.missionId)}>
        {a.kind==="WORK_REVIEW"?"Ouvrir la réparation":"Ouvrir la mission"}
      </button>
    </li>)}</ul>
  </section>;
}
