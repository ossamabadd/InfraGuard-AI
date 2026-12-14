import {useEffect,useId,useState} from "react";
import type {FormEvent,InputHTMLAttributes,ReactNode} from "react";
import {request} from "./api";

type Site={id:string;name:string;region:string};
type Zone={id:string;name:string};
type Equipment={id:string;zoneId:string;parentId:string|null;code:string;name:string;type:string;latitude:number|null;longitude:number|null};
type SiteRole="INSPECTOR"|"SUPERVISOR"|"TECHNICIAN";
type Access={subject:string;role:SiteRole;displayName?:string};
type Detail={zones:Zone[];equipment:Equipment[]};
type Checklist={id:string;name:string;version:number};
type Item={code:string;label:string;required:boolean;photoRequired:boolean};
type Entry=Item & {key:number};
const root="/catalog";
const roles={TECHNICIAN:"Technicien",SUPERVISOR:"Responsable technique",INSPECTOR:"Inspection seule (ancien rôle)"} as const;
const uuid="[0-9A-Fa-f]{8}\\x2d[0-9A-Fa-f]{4}\\x2d[0-9A-Fa-f]{4}\\x2d[0-9A-Fa-f]{4}\\x2d[0-9A-Fa-f]{12}";
const val=(form:FormData,key:string)=>String(form.get(key)??"").trim();
const num=(form:FormData,key:string)=>val(form,key)===""?null:Number(val(form,key));
const post=<T,>(path:string,data:unknown)=>request<T>(root+path,{method:"POST",body:JSON.stringify(data)});
const read=<T,>(path:string,signal?:AbortSignal)=>request<T>(root+path,{signal});
const error=(e:unknown)=>e instanceof Error?e.message:"Une erreur est survenue.";
function Field({label,...props}:InputHTMLAttributes<HTMLInputElement>&{label:string}) {
  const id=useId();
  return <div className="grid gap-1"><label htmlFor={id}>{label}{props.required?" *":""}</label>
    <input {...props} id={id} className="field min-h-12 text-base"/></div>;
}
function Editor({label,button,children,save}:{label:string;button:string;children:ReactNode;save:(data:FormData)=>Promise<void>}) {
  const id=useId(), [busy,setBusy]=useState(false),[issue,setIssue]=useState(""),[done,setDone]=useState("");
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault(); if(busy)return; const form=event.currentTarget;
    setBusy(true);setIssue("");setDone("");
    try {await save(new FormData(form));form.reset();setDone("Enregistré.");}
    catch(e){setIssue(error(e));} finally{setBusy(false);}
  }
  return <form method="post" aria-labelledby={id} onSubmit={submit} className="grid gap-3" aria-busy={busy}>
    <h3 id={id} className="font-semibold">{label}</h3>{children}
    <button type="submit" className="action min-h-12 justify-self-start" disabled={busy}>{button}</button>
    {issue&&<p role="alert" className="text-sm text-red-800">{issue}</p>}
    <p role="status" className="meta empty:hidden">{done}</p>
  </form>;
}

export function CatalogAdmin() {
  const [sites,setSites]=useState<Site[]>([]),[site,setSite]=useState(""),[lists,setLists]=useState<Checklist[]>([]);
  const [list,setList]=useState(""),[issue,setIssue]=useState("");
  useEffect(()=>{
    const controller=new AbortController();
    Promise.all([read<Site[]>("/sites",controller.signal),read<Checklist[]>("/checklists",controller.signal)])
      .then(([s,c])=>{if(!controller.signal.aborted){setSites(s);setLists(c);}})
      .catch(e=>{if(!controller.signal.aborted)setIssue(error(e));});
    return ()=>controller.abort();
  },[]);
  const selected=lists.find(c=>c.id===list);
  return <section aria-labelledby="catalog-title" className="grid gap-4">
    <div><h2 id="catalog-title" className="sr-only">Référentiel</h2>
      <p className="meta">Organisez les sites, les équipements et les versions des checklists. Les champs marqués * sont obligatoires.</p></div>
    {issue&&<p role="alert" className="text-red-800">{issue}</p>}
    <div className="grid items-start gap-4 lg:grid-cols-2">
      <section className="panel grid gap-5" aria-labelledby="sites-heading">
        <h3 id="sites-heading" className="text-xl font-semibold">Sites et équipements</h3>
        <Editor label="Nouveau site" button="Créer le site" save={async f=>{
          const created=await post<Site>("/sites",{name:val(f,"name"),region:val(f,"region")});
          setSites(s=>[...s,created].sort((a,b)=>a.name.localeCompare(b.name)));setSite(created.id);
        }}>
          <Field label="Nom du site" name="name" required maxLength={140}/><Field label="Région" name="region" required maxLength={140}/>
        </Editor>
        <label>Site à administrer<select name="site" className="field min-h-12 text-base" value={site} onChange={e=>setSite(e.target.value)}>
          <option value="">Choisir un site</option>{sites.map(s=><option key={s.id} value={s.id}>{s.name} · {s.region}</option>)}
        </select></label>
        {site&&<SiteAdmin key={site} id={site}/>}
      </section>
      <section className="panel grid gap-5" aria-labelledby="checklists-heading">
        <h3 id="checklists-heading" className="text-xl font-semibold">Checklists partagées</h3>
        <p className="meta">Une nouvelle version ne modifie pas les missions déjà planifiées.</p>
        <label>Checklist<select name="checklist" className="field min-h-12 text-base" value={list} onChange={e=>setList(e.target.value)}>
          <option value="">Créer une checklist</option>{lists.map(c=><option key={c.id} value={c.id}>{c.name} · v{c.version}</option>)}
        </select></label>
        <ChecklistAdmin key={selected?selected.id+":"+selected.version:"new"} checklist={selected} saved={value=>{
          setLists(old=>[...old.filter(c=>c.id!==value.id),value].sort((a,b)=>a.name.localeCompare(b.name)));setList(value.id);
        }}/>
      </section>
    </div>
  </section>;
}

function SiteAdmin({id}:{id:string}) {
  const path="/sites/"+id;
  const [data,setData]=useState<Detail|null>(null),[issue,setIssue]=useState(""),[zoneId,setZone]=useState("");
  useEffect(()=>{
    const controller=new AbortController();
    read<Detail>(path,controller.signal).then(v=>{if(!controller.signal.aborted)setData(v);})
      .catch(e=>{if(!controller.signal.aborted)setIssue(error(e));});
    return ()=>controller.abort();
  },[path]);
  return <div className="grid gap-5 border-t border-slate-200 pt-4">
    {issue&&<p role="alert" className="text-red-800">{issue}</p>}
    {!data&&!issue&&<p role="status" className="meta">Chargement du site…</p>}
    {data&&<>
      <Editor label="Ajouter une zone" button="Créer la zone" save={async f=>{
        const v=await post<Zone>(path+"/zones",{name:val(f,"name")});
        setData(old=>old?{...old,zones:[...old.zones,v]}:old);setZone(v.id);
      }}><Field label="Nom de la zone" name="name" required maxLength={140}/></Editor>
      {data.zones.length>0&&<Editor label="Ajouter un équipement" button="Créer l’équipement" save={async f=>{
        const latitude=num(f,"latitude"),longitude=num(f,"longitude");
        if((latitude===null)!==(longitude===null))throw Error("Saisissez les deux coordonnées ou laissez-les vides.");
        const v=await post<Equipment>(path+"/equipment",{zoneId,parentId:val(f,"parentId")||null,code:val(f,"code"),
          name:val(f,"name"),type:val(f,"type"),latitude,longitude});
        setData(old=>old?{...old,equipment:[...old.equipment,v]}:old);
      }}>
        <label>Zone *<select className="field min-h-12 text-base" name="zoneId" required value={zoneId} onChange={e=>setZone(e.target.value)}>
          <option value="">Choisir une zone</option>{data.zones.map(z=><option key={z.id} value={z.id}>{z.name}</option>)}
        </select></label>
        <label>Équipement parent (facultatif)<select key={zoneId} className="field min-h-12 text-base" name="parentId">
          <option value="">Aucun</option>{data.equipment.filter(e=>e.zoneId===zoneId).map(e=><option key={e.id} value={e.id}>{e.code} · {e.name}</option>)}
        </select></label>
        <Field label="Code" name="code" maxLength={64} required spellCheck={false}/>
        <Field label="Nom de l’équipement" name="name" maxLength={160} required/>
        <Field label="Type" name="type" maxLength={80} required/>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Latitude (facultative)" name="latitude" type="number" step="any" min={-90} max={90}/>
          <Field label="Longitude (facultative)" name="longitude" type="number" step="any" min={-180} max={180}/>
        </div>
      </Editor>}
      <div><p className="meta">Équipements enregistrés : {data.equipment.length}</p>
        <ul className="mt-2 grid gap-1">{data.equipment.map(e=><li key={e.id}>{e.code} · {e.name} <span className="meta">({data.zones.find(z=>z.id===e.zoneId)?.name})</span></li>)}</ul>
      </div>
    </>}
  </div>;
}

export function AccessAdmin() {
  const {VITE_KEYCLOAK_URL:url, VITE_KEYCLOAK_REALM:realm}=import.meta.env;
  const consoleUrl=url.replace(/\/+$/,"")+"/admin/"+encodeURIComponent(realm)+"/console/#/"+encodeURIComponent(realm)+"/users";
  const [sites,setSites]=useState<Site[]>();
  const [site,setSite]=useState(""), [issue,setIssue]=useState("");
  useEffect(()=>{
    const controller=new AbortController();
    request<Site[]>("/admin/catalog/sites",{signal:controller.signal}).then(data=>{
      if(!controller.signal.aborted){setSites(data);if(data.length===1)setSite(data[0].id);}
    }).catch(e=>{if(!controller.signal.aborted)setIssue(error(e));});
    return ()=>controller.abort();
  },[]);
  return <div className="grid items-start gap-5 lg:grid-cols-[1fr_1.4fr]">
    <section className="panel grid gap-4">
      <h2>Comptes utilisateurs</h2>
      <p className="meta">Créez ou désactivez les comptes et attribuez leurs rôles dans la console Keycloak de votre organisation.</p>
      <a className="action justify-self-start" href={consoleUrl} target="_blank" rel="noopener noreferrer">Gérer les comptes dans Keycloak ↗</a>
      <p className="meta">Un droit d’administration Keycloak est nécessaire. Revenez ici pour affecter les accès aux sites.</p>
    </section>
    <section className="panel grid gap-4">
      <h2>Habilitations par site</h2>
      {issue&&<p className="callout warning" role="alert">{issue}</p>}
      {sites?.length===0?<p className="meta">Aucun site à administrer pour ce compte.</p>:
        <label>Site à administrer<select className="field" value={site} onChange={e=>setSite(e.target.value)}>
          <option value="">{sites?"Choisir un site":"Chargement…"}</option>
          {sites?.map(s=><option key={s.id} value={s.id}>{s.name} · {s.region}</option>)}
        </select></label>}
      {site&&<Permissions key={site} site={site}/>}
    </section>
  </div>;
}

function Permissions({site}:{site:string}) {
  const path="/admin/catalog/sites/"+site;
  const [revoke,setRevoke]=useState<Access|null>(null),[busy,setBusy]=useState(false);
  const [data,setData]=useState<{access:Access[]}>();
  const [issue,setIssue]=useState("");
  useEffect(()=>{
    const controller=new AbortController();
    request<{access:Access[]}>(path,{signal:controller.signal}).then(v=>{if(!controller.signal.aborted)setData(v);})
      .catch(e=>{if(!controller.signal.aborted)setIssue(error(e));});
    return ()=>controller.abort();
  },[path]);
  return <div className="grid gap-4">
    {issue&&<p role="alert" className="callout warning">{issue}</p>}
    {data&&<>
      <Editor label="Attribuer un accès au site" button="Attribuer l’accès" save={async f=>{
        const subject=val(f,"subject").toLowerCase(),role=val(f,"role") as SiteRole;
        const displayName=val(f,"displayName");
        await request(path+"/access/"+subject+"/"+role,{method:"PUT",body:JSON.stringify({displayName})});
        setData(await request<{access:Access[]}>(path));
      }}>
        <Field label="Identifiant UUID du compte Keycloak" name="subject" required pattern={uuid} autoCapitalize="none" spellCheck={false}/>
        <Field label="Nom affiché pour les affectations" name="displayName" maxLength={120} placeholder="Facultatif"/>
        <fieldset className="grid gap-1"><legend>Rôle du site *</legend>
          {Object.entries(roles).filter(([role])=>role!=="INSPECTOR").map(([role,label])=><label key={role} className="flex min-h-10 items-center gap-2">
            <input type="radio" name="role" value={role} required/>{label}</label>)}
        </fieldset>
      </Editor>
      <ul aria-label="Accès au site" className="grid gap-2">{data.access.map(a=><li key={a.subject+a.role} className="rounded-xl border border-slate-200 p-3">
        {a.displayName&&<p className="font-semibold">{a.displayName}</p>}
        <p>{roles[a.role]}</p><p className="meta break-all">{a.subject}</p>
        <button type="button" className="subtle mt-2 min-h-12" disabled={busy} onClick={()=>setRevoke(a)}>Retirer cet accès</button>
      </li>)}</ul>
      {revoke&&<div className="grid gap-2 rounded-xl border border-red-200/40 p-3" role="group" aria-label="Confirmation de retrait">
        <p>Retirer l’accès {roles[revoke.role]} à <span className="break-all">{revoke.displayName||revoke.subject}</span> ?</p>
        <div className="flex flex-wrap gap-2"><button type="button" className="action min-h-12" disabled={busy} onClick={async()=>{
          setBusy(true);setIssue("");
          try {await request(path+"/access/"+revoke.subject+"/"+revoke.role,{method:"DELETE"});
            setData(old=>old?{...old,access:old.access.filter(x=>x.role!==revoke.role||x.subject!==revoke.subject)}:old);setRevoke(null);
          }catch(e){setIssue(error(e));}finally{setBusy(false);}
        }}>Confirmer le retrait</button><button type="button" disabled={busy} className="subtle min-h-12" onClick={()=>setRevoke(null)}>Annuler</button></div>
      </div>}
    </>}
  </div>;
}

function ChecklistAdmin({checklist,saved}:{checklist?:Checklist;saved:(v:Checklist)=>void}) {
  const blank=(key:number):Entry=>({key,code:"",label:"",required:true,photoRequired:false});
  const [items,setItems]=useState<Entry[]|null>(checklist?null:[blank(0)]);
  const [issue,setIssue]=useState("");
  useEffect(()=>{
    if(!checklist)return;
    const controller=new AbortController();
    read<Item[]>("/checklists/"+checklist.id+"/versions/"+checklist.version,controller.signal)
      .then(values=>{if(!controller.signal.aborted)setItems(values.map((v,key)=>({...v,key})));})
      .catch(e=>{if(!controller.signal.aborted)setIssue(error(e));});
    return ()=>controller.abort();
  },[checklist]);
  if(!items)return issue?<p role="alert" className="text-red-800">{issue}</p>:<p role="status" className="meta">Chargement des contrôles…</p>;
  const change=(key:number,change:Partial<Item>)=>setItems(old=>old?.map(i=>i.key===key?{...i,...change}:i)??null);
  return <Editor label={checklist?"Préparer la version "+(checklist.version+1):"Nouvelle checklist"} button="Publier la version" save={async f=>{
    const body=items.map(({code,label,required,photoRequired})=>({code:code.trim(),label:label.trim(),required,photoRequired}));
    if(new Set(body.map(i=>i.code)).size!==body.length)throw Error("Chaque contrôle doit avoir un code différent.");
    saved(checklist?await post<Checklist>("/checklists/"+checklist.id+"/versions",{baseVersion:checklist.version,items:body})
      :await post<Checklist>("/checklists",{name:val(f,"name"),items:body}));
  }}>
    {!checklist&&<Field label="Nom de la checklist" name="name" maxLength={160} required/>}
    {items.map((i,index)=><fieldset key={i.key} className="grid gap-2 rounded-xl border border-slate-200 p-3">
      <legend className="px-1">Contrôle {index+1}</legend>
      <Field label="Code du contrôle" name={"code"+i.key} required maxLength={64} spellCheck={false} value={i.code} onChange={e=>change(i.key,{code:e.target.value})}/>
      <Field label="Libellé du contrôle" name={"label"+i.key} required maxLength={300} value={i.label} onChange={e=>change(i.key,{label:e.target.value})}/>
      <label className="flex min-h-10 items-center gap-2"><input type="checkbox" name={"required"+i.key} checked={i.required} onChange={e=>change(i.key,{required:e.target.checked})}/>Réponse obligatoire</label>
      <label className="flex min-h-10 items-center gap-2"><input type="checkbox" name={"photo"+i.key} checked={i.photoRequired} onChange={e=>change(i.key,{photoRequired:e.target.checked})}/>Photo obligatoire</label>
      {items.length>1&&<button type="button" className="subtle min-h-12 justify-self-start" onClick={()=>setItems(items.filter(r=>r.key!==i.key))}>Retirer le contrôle {index+1}</button>}
    </fieldset>)}
    {items.length<200&&<button type="button" className="subtle min-h-12 justify-self-start" onClick={()=>setItems([...items,blank(Math.max(...items.map(i=>i.key))+1)])}>Ajouter un contrôle</button>}
  </Editor>;
}
