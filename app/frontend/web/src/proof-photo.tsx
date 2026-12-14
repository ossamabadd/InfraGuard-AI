import {useEffect, useRef, useState} from "react";
import {request} from "./api";
import {Icon} from "./icons";

export type ProofMark = {x: number; y: number};

export function ProofPhoto({path, marks, description = "Preuve photographique de l’inspection"}:
  {path: string; marks: ProofMark[]; description?: string}) {
  const [src, setSrc] = useState("");
  const [issue, setIssue] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    setSrc("");
    setIssue(false);
    const controller = new AbortController();
    let object = "";
    request<Blob>(path, {signal: controller.signal}, true).then(blob => {
      if (!controller.signal.aborted) {
        object = URL.createObjectURL(blob);
        setSrc(object);
      }
    }).catch(() => { if (!controller.signal.aborted) setIssue(true); });
    return () => {
      controller.abort();
      if (object) URL.revokeObjectURL(object);
    };
  }, [path]);

  if (issue) return <p className="meta">Photo indisponible.</p>;
  if (!src) return <p className="meta">Chargement de la photo…</p>;
  const photo = <>
    <img src={src} alt={description + (marks.length ? " · " + marks.length + (marks.length > 1 ? " repères" : " repère") : "")}
      onError={() => setIssue(true)}/>
    {marks.map((point, index) => <span key={index} aria-hidden className="pin"
      style={{left: (point.x * 100) + "%", top: (point.y * 100) + "%"}}/>)}
  </>;
  return <>
    <button type="button" className="proof" aria-label="Agrandir la photo" aria-haspopup="dialog"
      onClick={() => dialog.current?.showModal()}>
      {photo}
      <span className="proof-action"><Icon name="expand"/></span>
    </button>
    <dialog className="proof-dialog" aria-label={description} ref={dialog}
      onClick={event => { if (event.target === event.currentTarget) dialog.current?.close(); }}>
      <div className="proof">
        {photo}
        <button type="button" aria-label="Fermer la photo" className="proof-action" onClick={() => dialog.current?.close()}>
          <Icon name="close"/>
        </button>
      </div>
    </dialog>
  </>;
}
