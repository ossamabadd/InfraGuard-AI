import React, { useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { auth, connect, request } from "./api";
import "./styles.css";
import {AnomalyPanel,WorkBoard} from "./work";
import {CatalogAdmin} from "./catalog";

type Mission = {id:string; siteId:string; siteName:string; equipmentName:string; inspectorId:string; dueAt:string; status:string; revision:number; checklistVersion:number};
type Bundle = { mission: Mission; items: {code:string;label:string;required:boolean;photoRequired:boolean}[] };
type Dossier = { observations: {item_code:string;answer:string;note:string}[];
  photos:{id:string;item_code:string;marks:{x:number;y:number}[]}[] };
type Catalog = {
  sites:{id:string;name:string;region:string}[];
  equipment:{id:string;siteId:string;name:string;code:string}[];
  inspectors:{id:string;siteId:string}[];
  technicians:{id:string;siteId:string}[];
  checklists:{id:string;name:string;version:number}[];
};
const names:Record<string,string> = {ASSIGNED:"Affectée",IN_PROGRESS:"En cours",PENDING_REVIEW:"En validation",
  CORRECTION_REQUIRED:"À corriger",APPROVED:"Approuvée",CANCELLED:"Annulée"};
const answers:Record<string,string> = {PASS:"Conforme",FAIL:"Défaut",NOT_APPLICABLE:"Sans objet"};
const date = (s:string) => new Intl.DateTimeFormat("fr-MA",{dateStyle:"medium",timeStyle:"short"}).format(new Date(s));
const errorText = (error:unknown) => error instanceof Error ? error.message : "Une erreur est survenue.";
const emptyCatalog:Catalog = {sites:[],equipment:[],inspectors:[],technicians:[],checklists:[]};

function Portal({connected}:{connected:boolean}) {
  const [ready,setReady] = useState(connected);
  const [missions,setMissions] = useState<Mission[]>([]);
  const [catalog,setCatalog] = useState<Catalog>(emptyCatalog);
  const [selected,setSelected] = useState<string|null>(null);
  const [bundle,setBundle] = useState<Bundle|null>(null);
  const [dossier,setDossier] = useState<Dossier|null>(null);
  const [loading,setLoading] = useState(false);
  const [issue,setIssue] = useState("");
  const [search,setSearch] = useState("");
  const [status,setStatus] = useState("");
  const [showWork,setShowWork] = useState(false);
  const [plan,setPlan] = useState(false);
  const [site,setSite] = useState("");
  const [reason,setReason] = useState("");
  const supervisor = auth?.hasRealmRole("supervisor") ?? false;
  const technician = auth?.hasRealmRole("technician") ?? false;
  const admin = auth?.hasRealmRole("admin") ?? false;
  const [showAdmin,setShowAdmin] = useState(admin && !supervisor && !technician && !auth?.hasRealmRole("inspector"));
  const missionRole = supervisor || (auth?.hasRealmRole("inspector") ?? false);
  const filtered = useMemo(()=>missions.filter(m=>(!status || m.status===status)
    && (m.equipmentName+" "+m.siteName+" "+m.id).toLocaleLowerCase("fr").includes(search.trim().toLocaleLowerCase("fr"))),
    [missions,search,status]);

  async function refresh() {
    const result:Mission[]=[];
    // Bound the interactive listing; move to server-side search before larger deployments.
    for (let offset=0;offset<500;offset+=100) {
      const page=await request<Mission[]>("/missions?limit=100&offset="+offset);
      result.push(...page);
      if(page.length<100) break;
    }
    setMissions(result);
  }
  async function open(id:string) {
    try {
      setIssue(""); setLoading(true); setSelected(id); setBundle(null); setDossier(null); setReason("");
      const path="/missions/"+encodeURIComponent(id);
      const [current, inspection] = await Promise.all([request<Bundle>(path),request<Dossier>(path+"/inspection")]);
      setBundle(current); setDossier(inspection);
    } catch(error) { setIssue(errorText(error)); } finally { setLoading(false); }
  }
  useEffect(()=>{
    if(!ready) return;
    const instance=auth;
    if(instance) instance.onAuthLogout=()=>setReady(false);
    if (!missionRole) return ()=>{ if(instance) instance.onAuthLogout=undefined; };
    setLoading(true);
    refresh().catch(e=>setIssue(errorText(e))).finally(()=>setLoading(false));
    if(supervisor) request<Catalog>("/planning").then(setCatalog).catch(e=>setIssue(errorText(e)));
    return ()=>{ if(instance) instance.onAuthLogout=undefined; };
  },[ready,supervisor,missionRole]);

  async function submitPlan(event:React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form=new FormData(event.currentTarget);
    const [checklistId,version]=String(form.get("checklist")).split(":");
    const planned=new Date(String(form.get("due")));
    if(Number.isNaN(planned.getTime())) {setIssue("Choisissez une échéance valide.");return;}
    try {
      setLoading(true);setIssue("");
      const created=await request<Mission>("/missions",{method:"POST",body:JSON.stringify({siteId:site,
        equipmentId:form.get("equipment"),inspectorId:form.get("inspector"),checklistId,
        checklistVersion:Number(version),dueAt:planned.toISOString()})});
      setPlan(false); await refresh(); await open(created.id);
    } catch(e) {setIssue(errorText(e));} finally{setLoading(false);}
  }
  async function review(action:"APPROVE"|"REQUEST_CORRECTION") {
    if(!bundle || (action==="REQUEST_CORRECTION" && !reason.trim())) return;
    try {
      setLoading(true);setIssue("");
      await request("/missions/"+bundle.mission.id+"/inspection/transitions",{method:"POST",
        body:JSON.stringify({operationId:crypto.randomUUID(),baseRevision:bundle.mission.revision,action,reason:reason.trim()||null})});
      await refresh(); await open(bundle.mission.id);
    } catch(e) {setIssue(errorText(e));} finally{setLoading(false);}
  }

  async function downloadReport(mission:Mission) {
    try {
      setIssue("");
      const report=await request<Blob>("/missions/"+mission.id+"/report",{},true);
      const url=URL.createObjectURL(report);
      const link=document.createElement("a");
      link.href=url;link.download="infraguard-"+mission.id+"-v"+mission.revision+".pdf";
      document.body.appendChild(link);link.click();link.remove();
      setTimeout(()=>URL.revokeObjectURL(url),30000);
    }catch(e){setIssue(errorText(e));}
  }


  if(!ready) return <main className="mx-auto grid min-h-screen max-w-xl items-center p-6"><section className="panel p-10">
    <p className="mb-3 text-xs font-semibold tracking-[.22em] text-teal-300">INFRAGUARD AI</p>
    <h1 className="text-4xl font-semibold">Supervision terrain</h1>
    <p className="meta my-5">Planifiez les missions, examinez les preuves et validez les inspections.</p>
    {auth ? <button className="action" onClick={()=>void auth?.login({redirectUri:location.origin+"/"})}>Se connecter</button>
      : <p className="badge inline-block">Configuration Keycloak requise</p>}
  </section></main>;
  return <main className="mx-auto max-w-7xl p-4 sm:p-8">
    <header className="mb-7 flex flex-wrap items-center justify-between gap-4">
      <div><p className="text-xs font-semibold tracking-[.22em] text-teal-300">INFRAGUARD AI • PORTAIL</p>
      <h1 className="mt-2 text-3xl font-semibold sm:text-4xl">Supervision terrain</h1></div>
      <div className="flex flex-wrap gap-2">{admin && (missionRole||technician) && <button type="button" className="subtle" aria-pressed={showAdmin} onClick={()=>{setShowAdmin(!showAdmin);if(showAdmin&&supervisor)request<Catalog>("/planning").then(setCatalog).catch(e=>setIssue(errorText(e)));}}>Administration</button>}{!showAdmin&&(supervisor||technician)&&missionRole&&<button className="subtle" onClick={()=>setShowWork(!showWork)}>{showWork?"Missions":"Interventions"}</button>}{supervisor && !showWork && !showAdmin && <button className="action" onClick={()=>setPlan(!plan)}>{plan?"Fermer":"Planifier une mission"}</button>}
      <button className="subtle" onClick={()=>void auth?.logout({redirectUri:location.origin+"/"})}>Déconnexion</button></div>
    </header>
    {issue && <p role="alert" className="my-3 rounded-xl border border-red-200/30 p-3 text-red-200">{issue}</p>}
    {admin && showAdmin && <CatalogAdmin/>}
    {!showAdmin && (showWork || !missionRole) && (supervisor||technician) && <WorkBoard supervisor={supervisor} />}
    {!admin && !missionRole && !technician && <p className="meta">Aucun rôle terrain ou supervision n’est attribué.</p>}
    {missionRole&&!showWork&&!showAdmin&&<>
    <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
      {[["Missions affichées",missions.length],["À examiner",missions.filter(m=>m.status==="PENDING_REVIEW").length],
      ["Approuvées",missions.filter(m=>m.status==="APPROVED").length]].map(([label,value])=><section className="panel" key={label}>
        <p className="meta">{label}</p><p className="mt-2 text-3xl font-semibold">{value}</p></section>)}
    </div>
    {plan && <form className="panel mb-5 grid gap-3 sm:grid-cols-2" onSubmit={e=>void submitPlan(e)}>
      <h2 className="text-lg font-semibold sm:col-span-2">Planifier une mission</h2>
      {catalog.sites.length===0 && <p className="meta sm:col-span-2">Aucun site n’est disponible pour votre compte.</p>}
      <label>Site<select className="field" required value={site} onChange={e=>setSite(e.target.value)}><option value="">Choisir</option>
        {catalog.sites.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
      <label>Équipement<select key={"e"+site} className="field" name="equipment" required><option value="">Choisir</option>
        {catalog.equipment.filter(s=>s.siteId===site).map(s=><option key={s.id} value={s.id}>{s.code} · {s.name}</option>)}</select></label>
      <label>Inspecteur<select key={"i"+site} className="field" name="inspector" required><option value="">Choisir</option>
        {catalog.inspectors.filter(s=>s.siteId===site).map(s=><option key={s.id} value={s.id}>{s.id}</option>)}</select></label>
      <label>Checklist<select className="field" name="checklist" required><option value="">Choisir</option>
        {catalog.checklists.map(c=><option key={c.id+":"+c.version} value={c.id+":"+c.version}>{c.name} · v{c.version}</option>)}</select></label>
      <label>Échéance<input className="field" name="due" type="datetime-local" required /></label>
      <div className="self-end"><button className="action" disabled={loading || !site}>Affecter la mission</button></div>
    </form>}
    <div className="grid gap-4 lg:grid-cols-[.9fr_1.2fr]">
      <section className="panel" aria-labelledby="missions-heading">
        <div className="mb-4 flex justify-between gap-2"><h2 className="text-xl font-semibold" id="missions-heading">Missions</h2>
          <button className="subtle" disabled={loading} onClick={()=>void refresh().catch(e=>setIssue(errorText(e)))}>Actualiser</button></div>
        <div className="mb-4 grid grid-cols-2 gap-2"><input className="field" aria-label="Rechercher" placeholder="Site ou équipement" value={search} onChange={e=>setSearch(e.target.value)}/>
          <select className="field" aria-label="Filtrer par statut" value={status} onChange={e=>setStatus(e.target.value)}><option value="">Tous les statuts</option>
            {Object.entries(names).map(([key,value])=><option key={key} value={key}>{value}</option>)}</select></div>
        {missions.length===500 && <p className="meta mb-3">500 dernières missions affichées.</p>}
        {filtered.length===0 && <p className="meta py-6">{loading?"Chargement…":"Aucune mission à afficher."}</p>}
        <ul className="grid gap-2">{filtered.map(m=><li key={m.id}>
          <button type="button" className={"w-full rounded-2xl border p-3 text-left hover:bg-white/5 "+(selected===m.id?"border-teal-300/50":"border-white/10")}
            aria-pressed={selected===m.id} disabled={loading} onClick={()=>void open(m.id)}>
            <div className="flex flex-wrap items-center justify-between gap-2"><span className="font-medium">{m.equipmentName}</span><span className="badge">{names[m.status]??m.status}</span></div>
            <p className="meta mt-1">{m.siteName} · {date(m.dueAt)}</p></button></li>)}</ul>
      </section>
      <section className="panel" aria-label="Détail de l’inspection">
        {!bundle ? <p className="meta">{loading && selected?"Ouverture du dossier…":"Sélectionnez une mission pour consulter son dossier."}</p> :
          <><div className="mb-5 flex flex-wrap items-start justify-between gap-2"><div>
            <h2 className="text-xl font-semibold">{bundle.mission.equipmentName}</h2><p className="meta">{bundle.mission.siteName} · Checklist v{bundle.mission.checklistVersion} · {bundle.items.length} contrôles</p></div>
            <span className="badge">{names[bundle.mission.status]??bundle.mission.status}</span></div>
          <ul className="grid gap-3">{bundle.items.map(item=>{
            const obs=dossier?.observations.find(o=>o.item_code===item.code);
            const photos=dossier?.photos.filter(p=>p.item_code===item.code)??[];
            return <li key={item.code} className="rounded-xl border border-white/10 p-3">
              <div className="flex justify-between gap-2"><h3 className="font-medium">{item.label}</h3><span className="meta">{obs?(answers[obs.answer]??obs.answer):"Non renseigné"}</span></div>
              {obs?.note && <p className="meta mt-2 whitespace-pre-wrap">{obs.note}</p>}
              {photos.length>0 && <div className="mt-3 grid gap-2 sm:grid-cols-2">{photos.map(p=><Photo key={p.id} mission={bundle.mission.id} photo={p}/>)}</div>}
            </li>;
          })}</ul>
          {bundle.mission.status==="APPROVED" && <button className="subtle mt-4" onClick={()=>void downloadReport(bundle.mission)}>Télécharger le rapport PDF</button>}
          {supervisor && bundle.mission.status==="APPROVED" && <AnomalyPanel key={bundle.mission.id} mission={bundle.mission.id} site={bundle.mission.siteId} defects={bundle.items.filter(i=>dossier?.observations.some(o=>o.item_code===i.code&&o.answer==="FAIL"))} technicians={catalog.technicians}/> }
          {supervisor && bundle.mission.status==="PENDING_REVIEW" && <div className="mt-5 grid gap-2">
            <label htmlFor="reason">Motif de correction</label>
            <textarea id="reason" className="field" value={reason} maxLength={2000} onChange={e=>setReason(e.target.value)} />
            <div className="flex flex-wrap gap-2"><button className="action" onClick={()=>void review("APPROVE")} disabled={loading}>Approuver</button>
              <button className="subtle" onClick={()=>void review("REQUEST_CORRECTION")} disabled={loading||!reason.trim()}>Demander une correction</button></div>
          </div>}
        </>}
      </section>
    </div>
    </>}
  </main>;
}
function Photo({mission,photo}:{mission:string;photo:Dossier["photos"][number]}) {
  const [src,setSrc]=useState(""); const [issue,setIssue]=useState(false);
  useEffect(()=>{
    let closed=false;let object="";
    request<Blob>("/missions/"+mission+"/inspection/photos/"+photo.id,{},true).then(blob=>{
      if(!closed){ object=URL.createObjectURL(blob);setSrc(object); }
    }).catch(()=>{ if(!closed)setIssue(true); });
    return ()=>{closed=true;if(object)URL.revokeObjectURL(object);};
  },[mission,photo.id]);
  return issue?<p className="meta">Photo indisponible</p>:src?<div className="relative w-fit">
    <img className="h-auto max-w-full rounded-xl" src={src} alt="Preuve photographique de l’inspection" />
    {photo.marks.map((p,i)=><span key={i} aria-hidden className="absolute size-3 -translate-1/2 rounded-full border-2 border-white bg-red-500" style={{left:(p.x*100)+"%",top:(p.y*100)+"%"}} />)}
  </div>:<p className="meta">Chargement de la photo…</p>;
}
const root=createRoot(document.getElementById("root")!);
root.render(<main className="mx-auto mt-14 max-w-lg p-6" aria-busy>Chargement du portail…</main>);
connect().then(connected=>root.render(<Portal connected={connected} />)).catch(()=>root.render(
  <main className="mx-auto mt-14 max-w-lg p-6" role="alert">Impossible de joindre le service d’identité. Vérifiez sa configuration puis rechargez cette page.</main>
));
