import {useMemo, useState} from "react";
import {Empty, Overview, Status, names, short, type Mission} from "./missions";
import {Icon} from "./icons";

function groupRounds(missions:Mission[]) {
  const groups=new Map<string,Mission[]>();
  for(const mission of missions){
    const id=mission.roundId||mission.id;
    if(!groups.has(id))groups.set(id,[]);
    groups.get(id)!.push(mission);
  }
  return [...groups].map(([id,stops])=>{
    stops.sort((a,b)=>(a.stopNumber??0)-(b.stopNumber??0));
    const head=stops[0];
    const done=stops.filter(m=>m.status==="APPROVED").length;
    const cancelled=stops.filter(m=>m.status==="CANCELLED").length;
    return {id,stops,head,done,cancelled,finished:done+cancelled===stops.length};
  }).sort((a,b)=>Number(a.finished)-Number(b.finished)||
    (a.finished?-1:1)*(Date.parse(a.head.dueAt)-Date.parse(b.head.dueAt)));
}

type Action = (id:string)=>void;

export function Rounds({missions,open,loading,created}:{missions:Mission[];open:Action;loading:boolean;created:string}){
  const groups=useMemo(()=>groupRounds(missions),[missions]);
  const recent=groups.find(round=>round.id===created);
  const [search,setSearch]=useState(""), [filter,setFilter]=useState("");
  const query=search.toLocaleLowerCase("fr").trim();
  const shown=groups.filter(({head,stops,finished})=>
    (!filter||finished===(filter==="finished"))&&[head.roundName,head.siteName,head.inspectorName,...stops.flatMap(s=>[s.equipmentName,s.equipmentCode])]
      .join(" ").toLocaleLowerCase("fr").includes(query))
    .sort((a,b)=>Number(b.id===created)-Number(a.id===created));
  return <section className="grid gap-5">
    {recent&&!query&&!filter&&<p className="callout" role="status"><Icon name="check"/>
      Tournée « {recent.head.roundName} » planifiée avec {recent.stops.length} étape{recent.stops.length>1?"s":""}.
    </p>}
    <div className="panel round-filters">
      <h2>Tournées <span className="total">{shown.length}</span></h2>
      <label className="search"><Icon name="search" size={17}/>
        <input className="field" type="search" aria-label="Rechercher une tournée" placeholder="Tournée, site ou équipement"
          value={search} onChange={e=>setSearch(e.target.value)}/>
      </label>
      <select className="field" aria-label="État des tournées" value={filter} onChange={e=>setFilter(e.target.value)}>
        <option value="">Tous les états</option><option value="active">À suivre</option><option value="finished">Terminées</option>
      </select>
    </div>
    {!shown.length&&<div className="panel"><Empty icon={query?"search":"rounds"}
      title={loading?"Chargement…":groups.length?"Aucune tournée correspondante":"Aucune tournée"}
      body={loading?"":groups.length?"Modifiez vos filtres.":"Les tournées planifiées apparaîtront ici."}/></div>}
    <div className="round-grid">
      {shown.map(({id,stops,head,done,cancelled,finished})=><article className="panel round" key={id}>
        <div className="record-title">
          <h2>{head.roundName||head.equipmentName}</h2>
          <span className="badge" data-state={finished&&done?"APPROVED":finished?"CANCELLED":"IN_PROGRESS"}>
            {finished?(done?"Terminée":"Annulée"):"À suivre"}
          </span>
        </div>
        <div className="record-meta mt-2">
          <span><Icon name="site" size={15}/>{head.siteName}</span>
          {head.inspectorName&&<span><Icon name="person" size={15}/>{head.inspectorName}</span>}
          <time dateTime={head.dueAt}><Icon name="calendar" size={15}/>{short(head.dueAt)}</time>
        </div>
        <progress aria-label="Inspections approuvées" max={Math.max(1,stops.length-cancelled)} value={done}/>
        <p className="meta">Approbations · {done} / {stops.length-cancelled}{cancelled>0&&" · Annulations · "+cancelled}</p>
        <ol className="stop-list">
          {stops.map((m,i)=><li key={m.id}>
            <button type="button" onClick={()=>open(m.id)}>
              <span className="step">{String(m.stopNumber??i+1).padStart(2,"0")}</span>
              <span className="min-w-0 grow"><strong>{m.equipmentName}</strong><small>{m.equipmentCode}</small></span>
              <Status status={m.status}/><Icon name="next" size={16}/>
            </button>
          </li>)}
        </ol>
      </article>)}
    </div>
  </section>;
}

export function Dashboard({missions,open,choose,seeRounds,seeAlerts,alerts}:{
  missions:Mission[];open:Action;choose:Action;seeRounds:()=>void;seeAlerts:()=>void;alerts:number;
}){
  const groups=useMemo(()=>groupRounds(missions),[missions]);
  const reviews=missions.filter(m=>m.status==="PENDING_REVIEW").sort((a,b)=>Date.parse(a.dueAt)-Date.parse(b.dueAt));
  const active=groups.filter(g=>!g.finished);
  const sites=new Set(missions.map(m=>m.siteId)).size;
  const statusCounts=Object.keys(names).map(status=>({status,total:missions.filter(m=>m.status===status).length}));
  return <>
    <Overview missions={missions} status="overview" choose={choose}/>
    <div className="overview-grid">
      <section className="panel">
        <div className="list-header">
          <h2>État des inspections</h2>
          <span className="meta">{sites} site{sites>1?"s":""}</span>
        </div>
        <div className="summary-bars">
          {statusCounts.map(({status,total})=><button type="button" key={status} data-state={status} onClick={()=>choose(status)}>
            <span>{names[status]}</span>
            <span aria-hidden><i style={{width:(100*total/Math.max(1,missions.length))+"%"}}/></span>
            <strong>{total}</strong>
          </button>)}
        </div>
      </section>
      <section className="panel">
        <div className="list-header">
          <h2>À examiner <span className="total">{reviews.length}</span></h2>
          <button className="text-action" onClick={()=>choose("PENDING_REVIEW")}>Tout voir <Icon name="arrow" size={16}/></button>
        </div>
        {reviews.length?<ul className="stop-list">
          {reviews.slice(0,4).map(m=><li key={m.id}>
            <button type="button" onClick={()=>open(m.id)}>
              <span className="metric-icon"><Icon name="missions" size={20}/></span>
              <span className="min-w-0 grow"><strong>{m.equipmentName}</strong><small>{m.siteName} · {short(m.dueAt)}</small></span>
              <Icon name="next" size={17}/>
            </button>
          </li>)}
        </ul>:<Empty icon="check" title="Aucune inspection à examiner" body="Les prochains dossiers soumis apparaîtront ici."/>}
        <button className="alert-link" onClick={seeAlerts}><Icon name="alerts" size={18}/>
          <span>{alerts} alerte{alerts>1?"s":""} de supervision</span><Icon name="next" size={16}/>
        </button>
      </section>
      <section className="panel lg:col-span-2">
        <div className="list-header">
          <h2>Tournées à suivre <span className="total">{active.length}</span></h2>
          <button className="text-action" onClick={seeRounds}>Toutes les tournées <Icon name="arrow" size={16}/></button>
        </div>
        {!active.length&&<p className="meta">Aucune tournée en cours ou à venir.</p>}
        <ul className="upcoming">
          {active.slice(0,5).map(({id,head,stops,done,cancelled})=>{
            const target=stops.find(m=>m.status!=="APPROVED"&&m.status!=="CANCELLED")!;
            return <li key={id}><button onClick={()=>open(target.id)}>
              <span><strong>{head.roundName||head.equipmentName}</strong><small>{head.siteName}</small></span>
              <time dateTime={head.dueAt}>{short(head.dueAt)}</time>
              <span>Approbations · {done} / {stops.length-cancelled}</span>
              <Status status={target.status}/><Icon name="next" size={16}/>
            </button></li>;
          })}
        </ul>
      </section>
    </div>
  </>;
}
