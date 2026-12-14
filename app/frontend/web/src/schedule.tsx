import {useState} from "react";

const clock=new Intl.DateTimeFormat("fr-FR",{hour:"2-digit",minute:"2-digit",timeZoneName:"shortOffset"});

/** Show the offset for the planned date, including any change in local time by then. */
export function timeZone(value:string){
  const date=new Date(value);
  if(!Number.isFinite(date.getTime()))return "";
  return clock.formatToParts(date).find(part=>part.type==="timeZoneName")?.value??"";
}

export function PlannedDate({name}:{name:"due"|"plannedFor"}){
  const [date,setDate]=useState("");
  const zone=timeZone(date);
  return <label>Date prévue
    <input className="field" name={name} type="datetime-local" required onChange={event=>setDate(event.target.value)}/>
    <span className="meta block mt-1" aria-live="polite">Heure locale{zone&&" · "+zone}</span>
  </label>;
}
