import {useEffect, useMemo, useRef, useState, type FormEvent} from "react";
import {Empty, Status} from "./missions";
import {Icon} from "./icons";
import {useRefresh} from "./useRefresh";
import {ApiError, request} from "./api";
import {ProofPhoto, type ProofMark} from "./proof-photo";

type Site = {id: string; name: string};
type Summary = {
  id: string; siteName: string; title: string; code: string; zone: string;
  plannedDate: string | null; importedAt: string;
};
type Detail = {dossier: Summary; controls: {
  title: string; answer: string; note: string;
  position: {latitude: number; longitude: number; accuracy: number | null; timestamp: number} | null;
  photos: {id: string; marks: ProofMark[]}[];
}[]};
type ImportResult = {id: string; created: boolean};

const route = "/expo-dossiers";
const pageSize = 50;
const answers:Record<string,string> = {Conforme:"PASS",Défaut:"FAIL",SansObjet:"NOT_APPLICABLE"};
const dateTime = new Intl.DateTimeFormat("fr-MA", {dateStyle: "medium", timeStyle: "short"});
const plannedDate = new Intl.DateTimeFormat("fr-MA", {dateStyle: "medium", timeZone: "UTC"});
const coordinates = new Intl.NumberFormat("fr-MA", {maximumFractionDigits: 5});
const importErrors: Record<number, string> = {
  403: "Votre compte n’a pas accès au site sélectionné.",
  409: "Une version de ce dossier est déjà importée pour ce site. La copie enregistrée reste disponible.",
  413: "Le fichier dépasse la limite de 8 Mo.",
  415: "Une photo du dossier n’est pas au format JPEG ou PNG.",
  422: "Le fichier est invalide ou le dossier est incomplet. Exportez un dossier terminé depuis InfraGuard.",
};
const message = (error: unknown) => error instanceof Error ? error.message : "Une erreur est survenue.";

export function ExpoDossiers() {
  const [sites, setSites] = useState<Site[]>();
  const [rows, setRows] = useState<Summary[]>([]);
  const [selection, setSelection] = useState("");
  const [detail, setDetail] = useState<Detail>();
  const [offset, setOffset] = useState(0);
  const [refresh, setRefresh] = useState(0);
  const [showImport, setShowImport] = useState(false);
  const [search,setSearch] = useState("");
  const [checked,setChecked] = useState<Date>();
  const [loading, setLoading] = useState(true);
  const [importing, setImporting] = useState(false);
  const [listIssue, setListIssue] = useState("");
  const [detailsIssue, setDetailsIssue] = useState("");
  const [importIssue, setImportIssue] = useState("");
  const [feedback, setFeedback] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const shown = useMemo(() => {
    const query = search.trim().toLocaleLowerCase("fr");
    return rows.filter(row => [row.title, row.code, row.siteName, row.zone].join(" ")
      .toLocaleLowerCase("fr").includes(query));
  }, [rows, search]);

  useEffect(() => {
    if (!showImport) return;
    setImportIssue("");
    setSites(undefined);
    const controller = new AbortController();
    request<Site[]>(route + "/sites", {signal: controller.signal}).then(sites => {
      if (!controller.signal.aborted) setSites(sites);
    }).catch(error => { if (!controller.signal.aborted) setImportIssue(message(error)); });
    return () => controller.abort();
  }, [showImport]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setListIssue("");
    request<Summary[]>(route + "?offset=" + offset, {signal: controller.signal}).then(rows => {
      if (controller.signal.aborted) return;
      setRows(rows);
      setChecked(new Date());
    }).catch(error => { if (!controller.signal.aborted) setListIssue(message(error)); }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [offset, refresh]);

  useRefresh(!loading && !importing && offset===0, async signal=>{
    try {
      const next=await request<Summary[]>(route+"?offset=0",{signal});
      if(signal.aborted)return;
      setRows(next);
      setListIssue("");
      setChecked(new Date());
    }catch(error){if(!signal.aborted)setListIssue(message(error));}
  });

  useEffect(() => {
    if (loading || listIssue || shown.some(row => row.id === selection)) return;
    // A manually re-imported duplicate may be older than the current page.
    if (selection && feedback && !search.trim()) return;
    setSelection(window.innerWidth >= 1024 ? shown[0]?.id ?? "" : "");
  }, [shown, selection, loading, listIssue, search, feedback]);

  useEffect(() => {
    setDetail(undefined);
    setDetailsIssue("");
    if (!selection) return;
    const controller = new AbortController();
    request<Detail>(route + "/" + selection, {signal: controller.signal}).then(detail => {
      if (!controller.signal.aborted) setDetail(detail);
    }).catch(error => { if (!controller.signal.aborted) setDetailsIssue(message(error)); });
    return () => controller.abort();
  }, [selection, refresh]);

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (importing) return;
    setImportIssue("");
    setFeedback("");
    const body = new FormData(event.currentTarget);
    const file = body.get("dossier");
    if (!(file instanceof File) || file.size === 0) {
      setImportIssue("Choisissez le fichier du dossier exporté depuis InfraGuard.");
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setImportIssue(importErrors[413]);
      return;
    }
    setImporting(true);
    try {
      const result = await request<ImportResult>(route, {method: "POST", body});
      if (fileInput.current) fileInput.current.value = "";
      setSelection(result.id);
      setShowImport(false);
      setSearch("");
      setOffset(0);
      setRefresh(value => value + 1);
      setFeedback(result.created ? "Dossier importé sur le portail." : "Ce dossier est déjà importé.");
    } catch (error) {
      setImportIssue(error instanceof ApiError ? importErrors[error.status] || error.message : message(error));
    } finally {
      setImporting(false);
    }
  }

  function move(page: number) {
    setSelection(""); setSearch(""); setOffset(page); setFeedback("");
  }
  const time=checked?.toLocaleTimeString("fr-FR",{hour:"2-digit",minute:"2-digit",second:"2-digit"});
  return <div className="grid gap-5">
    <section className="delivery-summary">
      <span className="symbol"><Icon name="expo" size={24}/></span>
      <div className="min-w-0 grow">
        <h2>Réception des inspections</h2>
        <p className="meta">{offset ? "Revenez à la première page pour suivre les nouveaux dossiers." :
          "Les dossiers envoyés par les téléphones apparaissent automatiquement ici."}</p>
      </div>
      <button className="subtle" onClick={()=>setShowImport(!showImport)} aria-expanded={showImport}>
        <Icon name={showImport?"close":"upload"} size={17}/>{showImport?"Fermer":"Importer un fichier"}
      </button>
    </section>
    {showImport&&<section className="panel">
      <h2>Import manuel</h2>
      <p className="meta mt-1">Choisissez un dossier JSON exporté depuis le carnet local (8 Mo maximum).</p>
      {sites?.length ? <form className="mt-4 grid items-end gap-3 md:grid-cols-[1fr_1.4fr_auto]" onSubmit={event=>void upload(event)}>
        <label>Site du dossier<select className="field" name="site" required defaultValue="">
          <option value="">Choisir un site</option>{sites.map(site=><option key={site.id} value={site.id}>{site.name}</option>)}
        </select></label>
        <label>Fichier InfraGuard<input ref={fileInput} type="file" className="field" name="dossier" accept=".json,application/json" required/></label>
        <button className="action" disabled={importing}>{importing?"Import en cours…":"Importer le dossier"}</button>
      </form> : !importIssue&&<p className="meta mt-4">{sites?"Une habilitation à un site est nécessaire.":"Chargement des sites…"}</p>}
      {importIssue&&<p className="callout warning mt-3" role="alert">{importIssue}</p>}
    </section>}
    {feedback&&<p className="callout" role="status">{feedback}</p>}
    <div className={"split"+(selection?" has-detail":"")}>
      <section className="panel master" aria-busy={loading}>
        <div className="list-header">
          <h2 aria-live="polite">Dossiers reçus <span className="total">{shown.length}</span></h2>
          <button className="icon-only" aria-label="Actualiser" title="Actualiser" disabled={loading} onClick={()=>setRefresh(value=>value+1)}>
            <Icon name="refresh" className={loading?"turning":""}/>
          </button>
        </div>
        <label className="search mb-4"><Icon name="search" size={17}/><input type="search" className="field"
          aria-label="Rechercher un dossier" placeholder="Équipement, code, site ou zone" value={search}
          onChange={e=>{setFeedback("");setSearch(e.target.value);}}/></label>
        {listIssue&&<p role="alert" className="callout warning">{listIssue}</p>}
        {loading ? <p className="meta">Chargement des dossiers…</p> :
        !shown.length ? <Empty icon={search?"search":"expo"} title={search?"Aucun résultat":"Aucun dossier reçu"}
          body={search?"Essayez une autre référence.":"Les dossiers synchronisés seront classés par date de réception."}/> :
          <ul className="records">
            {shown.map(row=><li key={row.id}>
              <button type="button" className="record" aria-pressed={selection===row.id} onClick={()=>{
                setSelection(row.id); setFeedback("");
                if (window.innerWidth < 1024) window.scrollTo(0,0);
              }}>
                <span className="record-title"><strong>{row.title}</strong><span className="reference">{row.code}</span></span>
                <span className="record-meta">
                  <span><Icon name="site" size={15}/>{row.siteName}</span>
                  <time dateTime={row.importedAt}><Icon name="time" size={15}/>{dateTime.format(new Date(row.importedAt))}</time>
                </span>
              </button>
            </li>)}
          </ul>}
        {(offset>0||rows.length===pageSize)&&<div className="mt-4 flex flex-wrap gap-2">
          <button className="subtle" disabled={!offset||loading} onClick={()=>move(offset-pageSize)}>Précédents</button>
          <button className="subtle" disabled={rows.length<pageSize||loading} onClick={()=>move(offset+pageSize)}>Suivants</button>
        </div>}
        {checked&&<p className="read-time">Actualisé à {time}</p>}
      </section>
      <section className="panel detail" aria-label="Détail du dossier Expo">
        <button className="text-action return" onClick={()=>setSelection("")}><Icon name="back"/>Dossiers reçus</button>
        {detailsIssue ? <p className="callout warning" role="alert">{detailsIssue}</p>
          : detail&&detail.dossier.id===selection ? <>
            <div className="detail-heading">
              <div className="record-title"><h2>{detail.dossier.title}</h2><span className="badge" data-state="APPROVED">Reçu</span></div>
              <div className="record-meta"><span><Icon name="site" size={16}/>{detail.dossier.siteName} · {detail.dossier.zone}</span>
                <span>{detail.dossier.code}</span>
              </div>
            </div>
            <dl className="receipt-dates">
              {detail.dossier.plannedDate&&<div><dt>Date du relevé</dt><dd>{plannedDate.format(new Date(detail.dossier.plannedDate))}</dd></div>}
              <div><dt>Réception au portail</dt><dd>{dateTime.format(new Date(detail.dossier.importedAt))}</dd></div>
            </dl>
            <h3>Relevé terrain</h3>
            <ol className="controls">
              {detail.controls.map((control,index)=><li key={index}>
                <span className="step">{String(index+1).padStart(2,"0")}</span>
                <div className="min-w-0 grow">
                  <div className="record-title">
                    <h4>{control.title}</h4>
                    <Status status={answers[control.answer] ?? "Résultat inconnu"}/>
                  </div>
                  {control.note&&<p className="meta mt-2 whitespace-pre-wrap">{control.note}</p>}
                  {control.position&&<p className="meta mt-2">
                    GPS · {coordinates.format(control.position.latitude)}°, {coordinates.format(control.position.longitude)}°
                    {control.position.accuracy!=null&&" · ± "+coordinates.format(control.position.accuracy)+" m"}
                    {" · "+dateTime.format(new Date(control.position.timestamp))}
                  </p>}
                  {control.photos.length>0&&<div className="mt-3 grid gap-2 sm:grid-cols-2">
                    {control.photos.map(photo=><ProofPhoto key={photo.id}
                      path={route+"/"+detail.dossier.id+"/photos/"+photo.id} marks={photo.marks}/>)}
                  </div>}
                </div>
              </li>)}
            </ol>
            <p className="read-time"><Icon name="lock" size={14}/>Copie du dossier mobile en lecture seule</p>
          </> : selection ? <p className="meta">Ouverture du dossier…</p> :
              <Empty icon="folder" title="Détail du dossier" body="Choisissez un dossier pour voir les contrôles, les photos et la position GPS."/>}
      </section>
    </div>
  </div>;
}
