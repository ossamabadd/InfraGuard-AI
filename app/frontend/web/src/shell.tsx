import {useEffect, useRef, useState, type ReactNode} from "react";
import {auth} from "./api";
import {Icon, Viaduct, Wordmark} from "./icons";

const pages = {
  dashboard: "Tableau de bord",
  rounds: "Tournées",
  missions: "Missions",
  expo: "Dossiers Expo",
  work: "Réparations",
  assets: "Carte des équipements",
  alerts: "Alertes",
  catalog: "Référentiel",
  admin: "Comptes et accès",
};
export type Page = keyof typeof pages;
export type Roles = {admin: boolean; supervisor: boolean; technician: boolean; inspector: boolean};

export function Access({state}: {state: "loading" | "welcome" | "error"}) {
  return <main className="access">
    <div className="access-art">
      <Wordmark/>
      <div className="access-caption">
        <p className="eyebrow">Portail de supervision</p>
        <h1>Supervision terrain</h1>
        <p>Planifiez les missions, examinez les relevés et suivez les interventions sur vos sites.</p>
      </div>
      <Viaduct/>
    </div>
    <div className="access-right">
      <section>
        <div className="symbol"><Icon name="lock" size={26}/></div>
        <h2>Accès au portail</h2>
        {state==="loading" ? <p role="status" className="meta">Ouverture de votre espace…</p> :
         state==="error" ? <>
          <p role="alert">Le service d’identité est indisponible. Vérifiez votre connexion.</p>
          <button className="action" onClick={()=>location.reload()}><Icon name="refresh"/>Réessayer</button>
        </> : auth ? <>
          <p className="meta">Utilisez le compte de votre organisation pour accéder à vos sites et à vos inspections.</p>
          <button className="action" onClick={()=>void auth?.login({redirectUri:location.origin+"/"})}>
            Se connecter <Icon name="arrow"/>
          </button>
          <p className="provider"><Icon name="lock" size={15}/>Connexion sécurisée avec Keycloak</p>
        </> : <div className="setup-message" role="status">
          <h3>Configuration Keycloak requise</h3>
          <p>Renseignez l’adresse du service d’identité, le realm et le client du portail dans la configuration web.</p>
        </div>}
      </section>
    </div>
  </main>;
}

export function Shell({page, navigate, roles, count, mode, actions, children}: {
  page: Page; navigate: (page: Page)=>void; roles: Roles; count: number;
  mode: "live"|"polling"|"connecting"|"unavailable"; actions?: ReactNode; children: ReactNode;
}) {
  const [menu,setMenu]=useState(false);
  const [online,setOnline]=useState(navigator.onLine);
  const opener=useRef<HTMLButtonElement>(null);
  const nav=useRef<HTMLElement>(null);
  const {supervisor,inspector,admin,technician}=roles;
  const visible: Record<Page,boolean> = {
    dashboard:supervisor, rounds:inspector, missions:inspector, expo:inspector, work:technician,
    catalog:supervisor, assets:supervisor, alerts:supervisor, admin,
  };
  const user = auth?.tokenParsed;
  const name = String(user?.name || user?.preferred_username || "Mon compte");
  const role = supervisor?"Responsable technique":technician?"Technicien":inspector?"Technicien · Inspection":admin?"Administrateur":"Compte";
  const initials=name.split(/\s+/).slice(0,2).map(word=>word[0]).join("").toUpperCase();
  const status=!online?"Hors connexion":mode==="live"?"Alertes en direct":mode==="polling"?"Alertes périodiques":
    mode==="connecting"?"Connexion aux alertes…":"Alertes indisponibles";
  useEffect(()=>{
    const changed=()=>setOnline(navigator.onLine);
    window.addEventListener("online",changed); window.addEventListener("offline",changed);
    return ()=>{window.removeEventListener("online",changed); window.removeEventListener("offline",changed);};
  },[]);
  useEffect(()=>{
    if(!menu)return;
    const close=()=>{setMenu(false);opener.current?.focus();};
    const dismiss=(e:KeyboardEvent)=>{if(e.key==="Escape")close();};
    const wide=window.matchMedia("(min-width: 1024px)");
    const resize=()=>{if(wide.matches)setMenu(false);};
    nav.current?.querySelector<HTMLButtonElement>("[aria-current=page]")?.focus();
    document.addEventListener("keydown",dismiss);
    wide.addEventListener("change",resize);
    return ()=>{
      document.removeEventListener("keydown",dismiss);
      wide.removeEventListener("change",resize);
    };
  },[menu]);
  function go(target:Page){
    navigate(target);
    setMenu(false);
    requestAnimationFrame(()=>document.getElementById("page-title")?.focus());
    window.scrollTo(0,0);
  }
  return <div className="workspace">
    <div className="mobile-bar">
      <Wordmark/>
      <button ref={opener} aria-label="Menu principal" aria-controls="navigation" aria-expanded={menu}
        onClick={()=>setMenu(!menu)}><Icon name={menu?"close":"menu"} size={25}/></button>
    </div>
    {menu&&<div className="scrim" onClick={()=>setMenu(false)}/>}
    <aside className={"sidebar"+(menu?" expanded":"")} id="navigation">
      <Wordmark/>
      <nav ref={nav} aria-label="Navigation principale">
        <p className="nav-label">Espace de travail</p>
        {(Object.keys(pages) as Page[]).filter(key=>visible[key]).map(key=>
          <button key={key} type="button" aria-current={page===key?"page":undefined} onClick={()=>go(key)}>
            <Icon name={key}/><span>{key==="assets"?"Équipements":pages[key]}</span>
            {key==="alerts"&&count>0&&<span className="nav-count">{count}</span>}
          </button>)}
      </nav>
      <div className="nav-footer">
        {supervisor&&<div className="feed" data-live={online&&mode==="live"}><i/>{status}</div>}
        <div className="account">
          <span className="avatar">{initials}</span>
          <div><strong title={name}>{name}</strong><small>{role}</small></div>
          <button aria-label="Déconnexion" title="Déconnexion" onClick={()=>void auth?.logout({redirectUri:location.origin+"/"})}>
            <Icon name="logout"/>
          </button>
        </div>
      </div>
    </aside>
    <main className="workspace-main" inert={menu}>
      <header className="page-heading">
        <div>
          <p className="eyebrow">{page==="admin"?"Administration":supervisor?"Supervision terrain":"Espace technicien"}</p>
          <h1 id="page-title" tabIndex={-1}>{pages[page]}</h1>
        </div>
        {actions && <div className="heading-actions">{actions}</div>}
      </header>
      {!online && <p className="callout warning" role="status"><Icon name="warning"/>Hors connexion. Les données affichées peuvent avoir changé.</p>}
      {children}
    </main>
  </div>;
}
