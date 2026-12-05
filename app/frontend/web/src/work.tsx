import {useEffect,useState} from "react";
import type {FormEvent} from "react";
import {request} from "./api";

type Work = {id:string;missionId:string;siteId:string;technicianId:string;instruction:string;priority:string;status:string;revision:number};
type Anomaly = {id:string;itemCode:string;severity:string;description:string};
type Person = {id:string;siteId:string};
const label:Record<string,string>={ASSIGNED:"Affectée",IN_PROGRESS:"En cours",READY_FOR_REVIEW:"À vérifier",CLOSED:"Clôturée"};
const levels:Record<string,string>={LOW:"Faible",MEDIUM:"Moyenne",HIGH:"Haute",CRITICAL:"Critique"};
const message=(e:unknown)=>e instanceof Error?e.message:"Action impossible.";

export function WorkBoard({supervisor}:{supervisor:boolean}){
  const [work,setWork]=useState<Work[]>([]),[error,setError]=useState(""),[busy,setBusy]=useState(false);
  const [selected,select]=useState<Work|null>(null),[proof,setProof]=useState<string[]>([]);
  async function refresh(){setWork(await request<Work[]>("/work?limit=100"));}
  useEffect(()=>{refresh().catch(e=>setError(message(e)));},[]);
  async function open(item:Work){
    setBusy(true);setError("");select(item);setProof([]);
    try{setProof(await request<string[]>("/work/"+item.id+"/proof"));}
    catch(e){setError(message(e));}finally{setBusy(false);}
  }
  async function advance(status:string,note?:string) {
    if(!selected)return;
    const path="/work/"+selected.id;
    setBusy(true);setError("");
    try {
      const result=await request<{status:string;revision:number}>(path+"/transitions",{method:"POST",body:JSON.stringify({
        operationId:crypto.randomUUID(),revision:selected.revision,status,note})});
      select({...selected,...result});await refresh();
    }catch(e){setError(message(e));}finally{setBusy(false);}
  }
  async function upload(ev:FormEvent<HTMLFormElement>){
    ev.preventDefault();
    if(!selected)return;
    const form=new FormData(ev.currentTarget);
    const photo=form.get("photo");
    if(!(photo instanceof File)||!photo.size){setError("Sélectionnez une photo JPG ou PNG.");return;}
    setBusy(true);setError("");
    const path="/work/"+selected.id;
    try{
      await request(path+"/proof/"+crypto.randomUUID(),{method:"PUT",body:form});
      setProof(await request<string[]>(path+"/proof"));
    }catch(e){setError(message(e));}finally{setBusy(false);}
  }
  return <section className="panel">
    <div className="mb-4 flex justify-between gap-2"><h2 className="text-xl font-semibold">Interventions</h2>
      <button className="subtle" onClick={()=>void refresh().catch(e=>setError(message(e)))}>Actualiser</button></div>
    {error&&<p className="mb-2 text-red-200" role="alert">{error}</p>}
    {!work.length&&<p className="meta">Aucune intervention à afficher.</p>}
    <div className="grid gap-3 lg:grid-cols-2"><ul className="grid content-start gap-2">
      {work.map(w=><li key={w.id}><button type="button" className="w-full rounded-xl border border-white/10 p-3 text-left hover:bg-white/5"
        disabled={busy} aria-pressed={selected?.id===w.id} onClick={()=>void open(w)}>
        <span className="badge">{label[w.status]??w.status}</span>
        <span className="ml-2 font-medium">{w.instruction}</span><p className="meta mt-1">Priorité {levels[w.priority]??w.priority}</p>
      </button></li>)}</ul>
      {selected&&<div className="rounded-2xl border border-white/10 p-3">
        <h3 className="font-semibold">{selected.instruction}</h3>
        <p className="meta my-2">{label[selected.status]??selected.status}</p>
        <div className="mb-3 grid gap-2 sm:grid-cols-2">{proof.map(id=><Proof key={id} id={id} work={selected.id}/>)}</div>
        {!supervisor&&selected.status==="ASSIGNED"&&<button className="action" disabled={busy} onClick={()=>void advance("IN_PROGRESS")}>Démarrer</button>}
        {!supervisor&&selected.status==="IN_PROGRESS"&&<>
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
      </div>}
    </div>
  </section>;
}
function Proof({work,id}:{work:string;id:string}){
  const [src,setSrc]=useState("");
  useEffect(()=>{let active=true;let url="";
    request<Blob>("/work/"+work+"/proof/"+id,{},true).then(blob=>{if(active){url=URL.createObjectURL(blob);setSrc(url);}}).catch(()=>{});
    return ()=>{active=false;if(url)URL.revokeObjectURL(url);};
  },[work,id]);
  return src?<img className="max-w-full rounded-xl" src={src} alt="Preuve des travaux réalisés"/>:<p className="meta">Photo non disponible</p>;
}

export function AnomalyPanel({mission,site,defects,technicians}:{mission:string;site:string;
    defects:{code:string;label:string}[];technicians:Person[]}){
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
    try{await request(path+"/"+id+"/work",{method:"POST",body:JSON.stringify(Object.fromEntries(value))});form.reset();setNotice("Intervention créée.");}
    catch(e){setError(message(e));}finally{setBusy(false);}
  }
  return <div className="mt-5 grid gap-3"><h3 className="font-semibold">Anomalies et actions correctives</h3>
    {error&&<p className="text-sm text-red-200" role="alert">{error}</p>}
    {notice&&<p className="text-sm text-teal-200" role="status">{notice}</p>}
    {!defects.length?<p className="meta">Aucun défaut constaté à qualifier.</p>:<form className="grid gap-2" onSubmit={e=>void add(e)}>
      <select className="field" name="itemCode" aria-label="Contrôle" required><option value="">Choisir un défaut</option>
        {defects.map(d=><option key={d.code} value={d.code}>{d.label}</option>)}</select>
      <select className="field" name="severity" aria-label="Criticité">{Object.entries(levels).map(([k,l])=><option key={k} value={k}>{l}</option>)}</select>
      <textarea className="field" aria-label="Description de l’anomalie" placeholder="Description de l’anomalie" name="description" maxLength={3000} required />
      <div><button className="action" disabled={busy}>Enregistrer l’anomalie</button></div>
    </form>}
    {items.map(item=><div key={item.id} className="rounded-xl border border-white/10 p-3">
      <p className="font-medium">{item.description}</p><p className="meta mb-2">{item.itemCode} · {levels[item.severity]}</p>
      <form className="grid gap-2" onSubmit={e=>void assign(e,item.id)}>
        <select className="field" aria-label="Technicien" name="technicianId" required><option value="">Choisir un technicien</option>
          {technicians.filter(p=>p.siteId===site).map(p=><option key={p.id} value={p.id}>{p.id}</option>)}</select>
        <select className="field" name="priority" aria-label="Priorité">{Object.entries(levels).map(([k,l])=><option key={k} value={k}>{l}</option>)}</select>
        <textarea className="field" aria-label="Consignes" placeholder="Consignes" name="instruction" maxLength={3000} required />
        <div><button className="subtle" disabled={busy}>Affecter l’intervention</button></div>
      </form>
    </div>)}
  </div>;
}
