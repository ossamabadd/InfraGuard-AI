import {useEffect, useMemo, useRef, useState, type FormEvent} from "react";
import {createRoot} from "react-dom/client";
import "@fontsource-variable/dm-sans";
import "./styles.css";
import {auth, connect, request, requestPages} from "./api";
import {WorkBoard} from "./work";
import {AccessAdmin, CatalogAdmin} from "./catalog";
import {AssetMap, Alerts, useSupervisorAlerts} from "./supervision";
import {ExpoDossiers} from "./expo-dossiers";
import {Access, Shell, type Page} from "./shell";
import {Empty, Inspection, MissionRow, Overview, Plan, names, type Bundle, type Catalog, type Dossier, type Mission} from "./missions";
import {Icon} from "./icons";
import {useRefresh} from "./useRefresh";
import {Dashboard,Rounds} from "./rounds";

const errorText = (e:unknown) => e instanceof Error ? e.message : "Une erreur est survenue.";
const emptyCatalog:Catalog = {sites:[],equipment:[],inspectors:[],technicians:[],checklists:[]};

function Portal() {
  const [ready,setReady] = useState(true);
  const admin=!!auth?.hasRealmRole("admin");
  const supervisor=!admin&&!!auth?.hasRealmRole("supervisor");
  const technician=!admin&&(supervisor||!!auth?.hasRealmRole("technician"));
  const inspector=!admin&&(technician||!!auth?.hasRealmRole("inspector"));
  const roles={supervisor,technician,inspector,admin};
  const missionRole=supervisor||inspector;
  const alertFeed=useSupervisorAlerts(ready&&supervisor);
  const [page,setPage]=useState<Page>(supervisor?"dashboard":inspector?"rounds":admin?"admin":"missions");
  const [missions,setMissions]=useState<Mission[]>([]);
  const [catalog,setCatalog]=useState<Catalog>(emptyCatalog);
  const [selected,setSelected]=useState("");
  const [detail,setDetail]=useState<{bundle:Bundle;dossier:Dossier}>();
  const [fetching,setFetching]=useState(false);
  const [saving,setSaving]=useState(false);
  const [issue,setIssue]=useState("");
  const [listIssue,setListIssue]=useState("");
  const [search,setSearch]=useState("");
  const [status,setStatus]=useState("");
  const [assetFilter,setAssetFilter]=useState("");
  const [plan,setPlan]=useState(false);
  const [createdRound,setCreatedRound]=useState("");
  const [workId,setWorkId]=useState("");
  const [site,setSite]=useState("");
  const [reason,setReason]=useState("");
  const [reload,setReload]=useState(0);
  const [lastRead,setLastRead]=useState<Date>();
  const [refreshDetail,setRefreshDetail]=useState(0);
  const reading=useRef(0);
  const filters=!!(search.trim()||status||assetFilter);
  const filtered=useMemo(()=>missions.filter(m=>(!status||m.status===status)&&(!assetFilter||m.equipmentId===assetFilter)
    && [m.equipmentName,m.siteName,m.inspectorName,m.roundName,m.equipmentCode,m.id].join(" ").toLocaleLowerCase("fr").includes(search.trim().toLocaleLowerCase("fr"))),
    [missions,search,status,assetFilter]);
  const updated=missions.find(m=>m.id===selected);
  const stale=detail&&updated&&updated.revision!==detail.bundle.mission.revision;
  const viewing=page==="missions"&&missionRole&&ready;
  const tracking=missionRole&&ready&&["dashboard","rounds","missions"].includes(page);
  const reloadList=()=>setReload(id=>id+1);
  const reset=()=>{setAssetFilter("");setSearch("");setStatus("");};
  function navigate(next:Page) {
    setIssue("");
    setCreatedRound("");
    setWorkId("");
    setPage(next);
    if(next==="missions"){reset();setSelected("");reloadList();}
  }

  async function refresh(signal:AbortSignal) {
    const version=++reading.current;
    try {
      const result=await requestPages<Mission>("/missions",signal);
      if(signal.aborted||version!==reading.current)return;
      setMissions(result);
      setLastRead(new Date());
      setListIssue("");
    }catch(error){if(!signal.aborted&&version===reading.current)setListIssue(errorText(error));}
  }
  useEffect(()=>{
    const instance=auth;
    if(instance)instance.onAuthLogout=()=>setReady(false);
    return ()=>{if(instance)instance.onAuthLogout=undefined;};
  },[]);
  useEffect(()=>{
    if(!tracking)return;
    const controller=new AbortController();
    setFetching(true);
    void refresh(controller.signal).finally(()=>{if(!controller.signal.aborted)setFetching(false);});
    return ()=>controller.abort();
  },[tracking,reload]);
  useRefresh(tracking&&!fetching&&!saving&&!plan,refresh);
  useEffect(()=>{
    if(!ready||!supervisor||(!tracking&&page!=="assets"))return;
    const controller=new AbortController();
    request<Catalog>("/planning",{signal:controller.signal}).then(data=>{
      if(!controller.signal.aborted)setCatalog(data);
    }).catch(e=>{if(!controller.signal.aborted)setIssue(errorText(e));});
    return ()=>controller.abort();
  },[page,tracking,ready,supervisor,reload]);

  // Keep a usable detail pane on wide screens. On a phone the list is the first view.
  useEffect(()=>{
    if(!viewing||fetching||!lastRead||listIssue||saving)return;
    if(!filtered.some(m=>m.id===selected)){
      const first=filtered.find(m=>m.status==="PENDING_REVIEW")??filtered[0];
      setSelected(window.matchMedia("(min-width: 1024px)").matches&&first?first.id:"");
    }
  },[viewing,filtered,fetching,lastRead,listIssue,selected,saving]);
  useEffect(()=>{
    setDetail(undefined);setReason("");
    if(!selected||!viewing)return;
    const controller=new AbortController();
    const path="/missions/"+encodeURIComponent(selected);
    const init={signal:controller.signal};
    setIssue("");
    Promise.all([request<Bundle>(path,init),request<Dossier>(path+"/inspection",init)])
      .then(([bundle,dossier])=>{
        if(controller.signal.aborted)return;
        if(bundle.mission.revision!==dossier.revision)throw Error("Le dossier a changé. Actualisez la mission.");
        setDetail({bundle,dossier});
      }).catch(error=>{if(!controller.signal.aborted)setIssue(errorText(error));});
    return ()=>controller.abort();
  },[selected,viewing,refreshDetail]);

  function open(id:string) {
    setIssue("");setSelected(id);
    setRefreshDetail(current=>current+1);
    if(window.innerWidth<1024)window.scrollTo(0,0);
  }
  function showMission(id:string) {
    navigate("missions");open(id);
    window.scrollTo(0,0);
  }

  async function submitPlan(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form=new FormData(event.currentTarget);
    const [checklistId,version]=String(form.get("checklist")).split(":");
    const planned=new Date(String(form.get("due")));
    if(Number.isNaN(planned.getTime())){setIssue("Choisissez une échéance valide.");return;}
    try {
      setSaving(true);setIssue("");
      const created=await request<Mission[]>("/missions/rounds",{method:"POST",body:JSON.stringify({
        operationId:form.get("operationId"),description:form.get("description"),siteId:site,
        equipmentIds:form.getAll("equipment"),inspectorId:form.get("inspector"),checklistId,
        checklistVersion:Number(version),dueAt:planned.toISOString()})});
      const ids=new Set(created.map(m=>m.id));
      setCreatedRound(created[0]?.roundId??"");
      setMissions(old=>[...created,...old.filter(m=>!ids.has(m.id))]);
      setPlan(false);reset();setSite("");setPage("rounds");reloadList();window.scrollTo(0,0);
    }catch(e){setIssue(errorText(e));}finally{setSaving(false);}
  }
  async function review(action:"APPROVE"|"REQUEST_CORRECTION") {
    if(!detail||saving||(action==="REQUEST_CORRECTION"&&!reason.trim()))return;
    const {mission}=detail.bundle;
    try {
      setSaving(true);setIssue("");
      await request("/missions/"+mission.id+"/inspection/transitions",{method:"POST",
        body:JSON.stringify({operationId:crypto.randomUUID(),baseRevision:mission.revision,action,reason:reason.trim()||null})});
      reloadList();open(mission.id);
    }catch(e){setIssue(errorText(e));}finally{setSaving(false);}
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

  if(!ready)return <Access state="welcome"/>;
  const current=detail?.bundle.mission.id===selected?detail:undefined;
  const actions=tracking&&<>
    <button className="subtle" disabled={fetching||saving} onClick={()=>{reloadList();if(viewing&&selected)open(selected);}}>
      <Icon name="refresh" className={fetching?"turning":""} size={17}/>Actualiser
    </button>
    {supervisor&&<button className="action" disabled={saving} onClick={()=>{setIssue("");setPlan(true);}}>
      <Icon name="plus"/>Planifier une tournée
    </button>}
  </>;
  return <Shell page={page} navigate={navigate} roles={roles} count={alertFeed.alerts.length} mode={alertFeed.mode} actions={actions}>
    {issue&&!plan&&<p role="alert" className="callout warning">{issue}</p>}
    {plan&&tracking&&supervisor&&<Plan catalog={catalog} site={site} onSite={setSite} loading={saving} issue={issue}
      submit={submitPlan} close={()=>{setPlan(false);setIssue("");}}/>}
    {tracking&&listIssue&&<p className="callout warning" role="alert">{listIssue}</p>}
    {page==="dashboard"&&supervisor&&<Dashboard missions={missions} open={showMission}
      choose={value=>{navigate("missions");setStatus(value);}} seeRounds={()=>navigate("rounds")}
      seeAlerts={()=>navigate("alerts")} alerts={alertFeed.alerts.length}/>}
    {page==="rounds"&&missionRole&&<Rounds key={createdRound} created={createdRound} missions={missions} open={showMission} loading={fetching}/>}
    {page==="expo"&&missionRole&&<ExpoDossiers/>}
    {page==="assets"&&supervisor&&<AssetMap sites={catalog.sites} equipment={catalog.equipment} onOpen={a=>{
      navigate("missions");setAssetFilter(a.id);
    }}/>}
    {page==="alerts"&&supervisor&&<Alerts feed={alertFeed} openMission={id=>{
      navigate("missions");open(id);
    }} openWork={id=>{navigate("work");setWorkId(id);}}/>}
    {page==="admin"&&admin&&<AccessAdmin/>}
    {page==="catalog"&&supervisor&&<CatalogAdmin/>}
    {page==="work"&&technician&&<WorkBoard key={workId} supervisor={supervisor} initialId={workId}/>}
    {!admin&&!missionRole&&!technician&&<Empty icon="lock" title="Aucun rôle attribué" body="Demandez un accès à votre administrateur."/>}
    {viewing&&<>
      <Overview missions={missions} status={status} choose={value=>{setStatus(value);setSelected("");}}/>
      <div className={"split"+(selected?" has-detail":"")}>
        <section className="panel master" aria-labelledby="missions-heading" aria-busy={fetching}>
          <div className="list-header">
            <h2 id="missions-heading">Suivi des missions <span className="total">{filtered.length}</span></h2>
            {filters&&<button className="text-action" onClick={reset}>Tout effacer</button>}
          </div>
          <div className="filters">
            <label className="search"><Icon name="search" size={17}/>
              <input type="search" className="field" aria-label="Rechercher" placeholder="Site ou équipement" value={search} onChange={e=>setSearch(e.target.value)}/>
            </label>
            <select className="field" aria-label="Filtrer par statut" value={status} onChange={e=>setStatus(e.target.value)}>
              <option value="">Tous les statuts</option>
              {Object.entries(names).map(([key,value])=><option key={key} value={key}>{value}</option>)}
            </select>
          </div>
          {assetFilter&&<button className="text-action mb-3" onClick={()=>setAssetFilter("")}>
            <Icon name="close" size={16}/>{catalog.equipment.find(a=>a.id===assetFilter)?.name||"Effacer le filtre équipement"}
          </button>}
          {!filtered.length?<Empty icon={filters?"search":"missions"} title={fetching?"Chargement…":filters?"Aucun résultat":"Aucune mission"}
            body={filters?"Modifiez vos filtres ou votre recherche.":fetching?"":supervisor?"Planifiez une tournée pour commencer le suivi.":"Vos prochaines affectations apparaîtront ici."}/>:
            <ul className="records">{filtered.map(m=><MissionRow key={m.id} mission={m} active={selected===m.id} open={()=>open(m.id)}/>)}</ul>}
          {lastRead&&<p className="read-time">Actualisé à {lastRead.toLocaleTimeString("fr-FR",{hour:"2-digit",minute:"2-digit"})}</p>}
        </section>
        <section className="panel detail" aria-label="Détail de l’inspection">
          <button className="text-action return" onClick={()=>setSelected("")}><Icon name="back"/>Toutes les missions</button>
          {stale&&<button className="callout warning w-full" onClick={()=>open(selected)}><Icon name="refresh"/>Nouvelle version disponible. Actualiser le dossier</button>}
          {current?<Inspection {...current} catalog={catalog} supervisor={supervisor} loading={saving||!!stale}
            reason={reason} setReason={setReason} review={review} download={()=>void downloadReport(current.bundle.mission)}/>:
            selected?<p role="status" className="meta">{issue?"Ouverture impossible. Actualisez la mission.":"Ouverture du dossier…"}</p>:
            <Empty icon="folder" title="Détail de l’inspection" body="Sélectionnez une mission pour consulter les contrôles et les preuves."/>}
        </section>
      </div>
    </>}
  </Shell>;
}
const root=createRoot(document.getElementById("root")!);
root.render(<Access state="loading"/>);
connect().then(ready=>root.render(ready?<Portal/>:<Access state="welcome"/>))
  .catch(()=>root.render(<Access state="error"/>));
