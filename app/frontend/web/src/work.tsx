import {useEffect,useState} from "react";
import type {FormEvent} from "react";
import {auth,memberLabel,request,requestPages,type SiteMember} from "./api";
import {useRefresh} from "./useRefresh";
import {Icon} from "./icons";
import {ProofPhoto} from "./proof-photo";
import {PlannedDate,timeZone} from "./schedule";

type Work = {id:string;missionId:string;siteId:string;technicianId:string;instruction:string;priority:string;status:string;revision:number;
  siteName:string;equipmentName:string;technicianName?:string;plannedFor?:string;executedAt?:string;result?:string};
type Anomaly = {id:string;itemCode:string;severity?:string;description:string;status:"PENDING"|"VALIDATED"|"REJECTED";
  source:"CHECKLIST"|"MANUAL";reviewNote?:string;reviewedAt?:string};
const format=(value:string)=>new Date(value).toLocaleString("fr-MA",{dateStyle:"medium",timeStyle:"short"});
const verdicts={PENDING:"À examiner",VALIDATED:"Validée",REJECTED:"Refusée"};
const label:Record<string,string>={ASSIGNED:"Affectée",IN_PROGRESS:"En cours",READY_FOR_REVIEW:"À vérifier",CLOSED:"Clôturée"};
const levels:Record<string,string>={LOW:"Faible",MEDIUM:"Moyenne",HIGH:"Haute",CRITICAL:"Critique"};
const message=(e:unknown)=>e instanceof Error?e.message:"Action impossible.";

export function WorkBoard({supervisor,initialId}:{supervisor:boolean;initialId:string}){
  const [work,setWork]=useState<Work[]>([]),[error,setError]=useState(""),[busy,setBusy]=useState(false);
  const [id,select]=useState(initialId),[evidence,setEvidence]=useState<{id:string;photos:string[]}>();
  const [search,setSearch]=useState(""),[status,setStatus]=useState("");
  const [loading,setLoading]=useState(true);
  const [details,setDetails]=useState(0);
  const filtered=work.filter(item=>(!status||item.status===status)&&
    [item.siteName,item.equipmentName,item.technicianName,item.instruction].join(" ").toLocaleLowerCase("fr").includes(search.trim().toLocaleLowerCase("fr")));
  const selected=filtered.find(item=>item.id===id);
  const own=!!selected&&selected.technicianId===auth?.subject;
  const proof=evidence?.id===id?evidence.photos:[];
  async function refresh(signal?:AbortSignal){
    if(!signal){setLoading(true);setError("");}
    try{
      const rows=await requestPages<Work>("/work",signal);
      if(signal?.aborted)return;
      setWork(rows);
      if(!signal)setDetails(n=>n+1);
    }catch(e){if(!signal?.aborted)setError(message(e));}
    finally{if(!signal)setLoading(false);}
  }
  useEffect(()=>{void refresh();},[]);
  useRefresh(!busy&&!loading,refresh);
  useEffect(()=>{
    if(selected||loading||busy||!filtered.length||!window.matchMedia("(min-width: 1024px)").matches)return;
    const urgent=filtered.find(w=>w.status===(supervisor?"READY_FOR_REVIEW":"IN_PROGRESS"));
    select((urgent??filtered.find(w=>w.status!=="CLOSED")??filtered[0]).id);
  },[filtered,selected,loading,busy,supervisor]);
  useEffect(()=>{
    if(!selected)return;
    const controller=new AbortController();
    const {id}=selected;
    request<string[]>("/work/"+id+"/proof",{signal:controller.signal})
      .then(photos=>{if(!controller.signal.aborted)setEvidence({id,photos});})
      .catch(e=>{if(!controller.signal.aborted)setError(message(e));});
    return ()=>controller.abort();
  },[selected?.id,selected?.revision,details]);
  function open(item:Work){
    select(item.id);setError("");
    if(window.innerWidth<1024)window.scrollTo(0,0);
  }
  async function advance(status:string,note?:string) {
    if(!selected)return;
    const path="/work/"+selected.id;
    setBusy(true);setError("");
    try {
      const result=await request<{status:string;revision:number}>(path+"/transitions",{method:"POST",body:JSON.stringify({
        operationId:crypto.randomUUID(),revision:selected.revision,status,note})});
      setStatus("");
      setWork(old=>old.map(row=>row.id===selected.id?{...row,...result}:row));
      await refresh();
    }catch(e){setError(message(e));}finally{setBusy(false);}
  }
  async function upload(ev:FormEvent<HTMLFormElement>){
    ev.preventDefault();
    if(!selected)return;
    const form=ev.currentTarget;
    const data=new FormData(form);
    const photo=data.get("photo");
    if(!(photo instanceof File)||!photo.size||photo.size>8*1024*1024){setError("Sélectionnez une photo JPG ou PNG de 8 Mo maximum.");return;}
    setBusy(true);setError("");
    const path="/work/"+selected.id;
    try{
      await request(path+"/proof/"+crypto.randomUUID(),{method:"PUT",body:data});
      const photos=await request<string[]>(path+"/proof");
      setEvidence({id:selected.id,photos});form.reset();
    }catch(e){setError(message(e));}finally{setBusy(false);}
  }
  return <>
    {error&&<p className="callout warning" role="alert">{error}</p>}
    <div className={"split"+(selected?" has-detail":"")}>
      <section className="panel master">
        <div className="list-header">
          <h2>{supervisor?"Suivi des travaux":"Mes travaux"} <span className="total">{filtered.length}</span></h2>
          <button className="icon-only" aria-label="Actualiser" title="Actualiser" disabled={busy||loading}
            onClick={()=>void refresh()}><Icon name="refresh" className={loading?"turning":""}/></button>
        </div>
        <div className="filters">
          <label className="search"><Icon name="search" size={17}/>
            <input type="search" className="field" aria-label="Rechercher une réparation" placeholder="Site ou équipement"
              value={search} onChange={event=>setSearch(event.target.value)}/>
          </label>
          <select className="field" aria-label="État des réparations" value={status} onChange={event=>setStatus(event.target.value)}>
            <option value="">Tous les états</option>
            {Object.entries(label).map(([key,name])=><option key={key} value={key}>{name}</option>)}
          </select>
        </div>
        {!filtered.length&&!error&&<div className="empty">
          <span className="symbol"><Icon name="work" size={24}/></span>
          <h3>{loading?"Chargement…":work.length?"Aucun résultat":"Aucune intervention"}</h3>
          {!loading&&<p className="meta">{work.length?"Modifiez vos filtres.":supervisor?"Les travaux affectés depuis une inspection apparaîtront ici.":"Vos prochaines interventions apparaîtront ici."}</p>}
        </div>}
        <ul className="records">
          {filtered.map(w=><li key={w.id}><button type="button" className="record"
            disabled={busy||loading} aria-pressed={selected?.id===w.id} onClick={()=>open(w)}>
            <span className="record-title"><strong>{w.equipmentName}</strong><span className="badge" data-state={w.status}>{label[w.status]??w.status}</span></span>
            <span className="meta">{w.siteName} · Priorité {levels[w.priority]??w.priority}</span>
            <span className="record-meta">
              {w.plannedFor&&<time dateTime={w.plannedFor}><Icon name="calendar" size={15}/>{format(w.plannedFor)}</time>}
              {w.technicianId===auth?.subject?<span className="badge" data-state="ASSIGNED">Pour moi</span>:
                w.technicianName&&<span><Icon name="person" size={15}/>{w.technicianName}</span>}
            </span>
          </button></li>)}
        </ul>
      </section>
      {selected&&<section key={selected.id} className="panel detail">
        <button className="text-action return" disabled={busy} onClick={()=>{select("");window.scrollTo(0,0);}}><Icon name="back"/>Toutes les réparations</button>
        <div className="detail-heading">
          <div className="record-title"><h2>{selected.equipmentName}</h2><span className="badge" data-state={selected.status}>{label[selected.status]}</span></div>
          <div className="record-meta">
            <span><Icon name="site" size={16}/>{selected.siteName}</span>
            {selected.plannedFor&&<time dateTime={selected.plannedFor}><Icon name="calendar" size={16}/>{format(selected.plannedFor)} {timeZone(selected.plannedFor)}</time>}
            {selected.technicianName&&<span><Icon name="person" size={16}/>{selected.technicianName}</span>}
          </div>
        </div>
        <h4 className="mt-5">Consignes</h4><p className="meta my-2 whitespace-pre-wrap">{selected.instruction}</p>
        {selected.result&&<><h4 className="mt-4">Travaux réalisés</h4>
          <p className="meta my-2 whitespace-pre-wrap">{selected.result}</p>
          {selected.executedAt&&<p className="meta mb-3">{format(selected.executedAt)}</p>}</>}
        <div className="mb-3 grid gap-2 sm:grid-cols-2">{proof.map(id=><ProofPhoto key={id}
          path={"/work/"+selected.id+"/proof/"+id} marks={[]} description="Preuve des travaux réalisés"/>)}</div>
        {own&&selected.status==="ASSIGNED"&&<button className="action" disabled={busy} onClick={()=>void advance("IN_PROGRESS")}>Démarrer</button>}
        {own&&selected.status==="IN_PROGRESS"&&<>
          <form className="mb-4 grid gap-2" onSubmit={e=>void upload(e)}>
            <label className="meta">Photo des travaux<input className="field" name="photo" type="file" accept="image/jpeg,image/png" required /></label>
            <div><button className="subtle" disabled={busy}>Ajouter la preuve</button></div>
          </form>
          <form className="grid gap-2" onSubmit={e=>{e.preventDefault();void advance("READY_FOR_REVIEW",String(new FormData(e.currentTarget).get("note")));}}>
            <label className="meta">Travaux réalisés<textarea className="field" name="note" maxLength={3000} required /></label>
            <div><button className="action" disabled={busy||!proof.length}>Soumettre pour vérification</button></div>
          </form>
        </>}
        {supervisor&&selected.status==="READY_FOR_REVIEW"&&proof.length>0&&
          <button className="action" disabled={busy} onClick={()=>void advance("CLOSED")}>Clôturer après vérification</button>}
      </section>}
    </div>
  </>;
}

export function AnomalyPanel({mission,site,defects,technicians}:{mission:string;site:string;
    defects:{code:string;label:string}[];technicians:SiteMember[]}){
  const [items,setItems]=useState<Anomaly[]>([]),[error,setError]=useState(""),[notice,setNotice]=useState(""),[busy,setBusy]=useState(false);
  const path="/missions/"+mission+"/anomalies";
  async function refresh(){setItems(await request<Anomaly[]>(path));}
  useEffect(()=>{refresh().catch(e=>setError(message(e)));},[path]);
  async function add(ev:FormEvent<HTMLFormElement>){
    ev.preventDefault();const form=ev.currentTarget;const value=new FormData(form);
    setBusy(true);setError("");setNotice("");
    try{await request(path,{method:"POST",body:JSON.stringify(Object.fromEntries(value))});form.reset();await refresh();}
    catch(e){setError(message(e));}finally{setBusy(false);}
  }
  async function assign(ev:FormEvent<HTMLFormElement>,id:string){
    ev.preventDefault();const form=ev.currentTarget;const value=new FormData(form);
    setBusy(true);setError("");setNotice("");
    try{
      const plannedFor=new Date(String(value.get("plannedFor"))).toISOString();
      await request(path+"/"+id+"/work",{method:"POST",body:JSON.stringify({...Object.fromEntries(value),plannedFor})});
      form.reset();setNotice("Réparation planifiée. Retrouvez le suivi dans Réparations.");
    }
    catch(e){setError(message(e));}finally{setBusy(false);}
  }
  async function review(event:FormEvent<HTMLFormElement>,id:string) {
    event.preventDefault();
    const value=new FormData(event.currentTarget);
    const status=(event.nativeEvent as SubmitEvent).submitter?.getAttribute("value");
    if(!status)return;
    const note=String(value.get("note")||"").trim();
    const severity=String(value.get("severity")||"");
    if(status==="REJECTED"&&!note){setError("Indiquez le motif du refus.");return;}
    if(status==="VALIDATED"&&!severity){setError("Indiquez la gravité pour valider l’anomalie.");return;}
    setBusy(true);setError("");setNotice("");
    try{
      await request(path+"/"+id+"/review",{method:"POST",body:JSON.stringify({status,note,severity:severity||null})});
      await refresh();setNotice(status==="VALIDATED"?"Anomalie validée. Vous pouvez planifier une réparation.":"Refus enregistré.");
    }catch(e){setError(message(e));}finally{setBusy(false);}
  }
  return <div className="mt-5 grid gap-3"><h3 className="font-semibold">Anomalies et actions correctives</h3>
    {error&&<p className="text-sm text-red-800" role="alert">{error}</p>}
    {notice&&<p className="text-sm text-teal-800" role="status">{notice}</p>}
    {!defects.length?<p className="meta">Aucun défaut constaté à qualifier.</p>:<details>
      <summary className="text-action"><Icon name="plus" size={16}/>Signaler une autre anomalie</summary>
      <form className="grid gap-2" onSubmit={e=>void add(e)}>
      <select className="field" name="itemCode" aria-label="Contrôle" required><option value="">Choisir un défaut</option>
        {defects.map(d=><option key={d.code} value={d.code}>{d.label}</option>)}</select>
      <select className="field" name="severity" aria-label="Criticité">{Object.entries(levels).map(([k,l])=><option key={k} value={k}>{l}</option>)}</select>
      <textarea className="field" aria-label="Description de l’anomalie" placeholder="Description de l’anomalie" name="description" maxLength={3000} required />
      <div><button className="action" disabled={busy}>Enregistrer l’anomalie</button></div>
    </form></details>}
    {items.map(item=><article key={item.id} className="rounded-xl border border-slate-200 p-4">
      <div className="record-title">
        <h4>{defects.find(d=>d.code===item.itemCode)?.label??item.itemCode}</h4>
        <span className="badge" data-state={item.status==="PENDING"?"PENDING_REVIEW":item.status==="VALIDATED"?"PASS":"FAIL"}>{verdicts[item.status]}</span>
      </div>
      <p className="meta mt-1">{item.source==="CHECKLIST"?"Relevé terrain":"Signalement manuel"}{item.severity&&" · Gravité "+levels[item.severity].toLowerCase()}</p>
      <p className="my-3 whitespace-pre-wrap">{item.description}</p>
      {item.reviewedAt&&<p className="meta mb-2">Décision du {format(item.reviewedAt)}{item.reviewNote&&" · "+item.reviewNote}</p>}
      {item.status==="PENDING"&&<form className="grid gap-3" onSubmit={e=>void review(e,item.id)}>
        <label>Gravité<select className="field" name="severity" defaultValue={item.severity||""}>
          <option value="">Choisir un niveau</option>
          {Object.entries(levels).map(([k,l])=><option key={k} value={k}>{l}</option>)}</select></label>
        <label>Commentaire de validation<textarea className="field" name="note" maxLength={1200} placeholder="Motif obligatoire en cas de refus"/></label>
        <div className="flex flex-wrap gap-2">
          <button type="submit" className="action" disabled={busy} value="VALIDATED">Valider l’anomalie</button>
          <button type="submit" className="subtle" disabled={busy} value="REJECTED">Refuser</button>
        </div>
      </form>}
      {item.status==="VALIDATED"&&<details>
        <summary className="text-action"><Icon name="calendar" size={16}/>Planifier une réparation</summary>
        <form className="mt-2 grid gap-3" onSubmit={e=>void assign(e,item.id)}>
          <label>Technicien<select className="field" name="technicianId" required><option value="">Choisir un technicien</option>
            {technicians.filter(p=>p.siteId===site).map(p=><option key={p.id} value={p.id} title={p.id}>{memberLabel(p)}</option>)}</select></label>
          <PlannedDate name="plannedFor"/>
          <label>Priorité<select className="field" name="priority" defaultValue={item.severity}>
            {Object.entries(levels).map(([k,l])=><option key={k} value={k}>{l}</option>)}</select></label>
          <label>Consignes<textarea className="field" name="instruction" maxLength={3000} required/></label>
          <div><button className="action" disabled={busy}>Affecter la réparation</button></div>
        </form>
      </details>}
    </article>)}
  </div>;
}
