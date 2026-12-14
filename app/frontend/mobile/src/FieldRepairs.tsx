import React,{useRef,useState} from "react";
import {Pressable,Text,TextInput,View} from "react-native";
import {randomUUID} from "expo-crypto";
import {type createFieldApi} from "./fieldApi";
import {takeFieldPhoto} from "./fieldPhoto";
import {isFieldAccessCurrent} from "./fieldRetention";
import {discardPhoto} from "./media";
import {PhotoView} from "./Evidence";
import {Icon} from "./Art";
import {Button,Chip,EmptyState,Info,Micro,Section,p,s} from "./ui";
import {emptyRepairs,repairDone,repairPending,repairProgressWriter,submitRepair,updateRepair,type Repair,type RepairBook} from "./repairQueue";
import {loadRepairs,saveRepairs,syncRepairs} from "./repairStore";

const priority={LOW:"faible",MEDIUM:"moyenne",HIGH:"haute",CRITICAL:"critique"};
const status={ASSIGNED:"Affectée",IN_PROGRESS:"En cours",READY_FOR_REVIEW:"En vérification",CLOSED:"Clôturée"};

export function useRepairBook(owner:string,report:(message:string)=>void){
  const [book,setBook]=useState(emptyRepairs);
  const [enabled,setEnabled]=useState(false);
  const current=useRef(emptyRepairs);
  const writes=useRef(Promise.resolve());
  function show(next:RepairBook){current.current=next;setBook(next);}
  function clear(){show(emptyRepairs);setEnabled(false);}
  async function open(subject:string,allowed?:boolean){
    await writes.current.catch(()=>{});
    const next=allowed===false?emptyRepairs:await loadRepairs(subject);
    show(next);
    setEnabled(allowed??!!next.verifiedAt);
  }
  async function save(next:RepairBook){
    show(next);
    const write=writes.current.catch(()=>{}).then(()=>saveRepairs(owner,next));
    writes.current=write;
    try{await write;}catch{throw Error("Enregistrement des travaux impossible. Vérifiez le stockage du téléphone.");}
  }
  async function sync(session:ReturnType<typeof createFieldApi>,signal:AbortSignal){
    if(!enabled)return false;
    const before=current.current;
    const commit=repairProgressWriter(before,()=>current.current,save);
    try{await writes.current;}catch{await commit(before);}
    if(signal.aborted)return false;
    await syncRepairs(session,owner,before,signal,commit);
    return current.current.visible.some(id=>{
      const row=current.current.items[id];
      return before.items[id]?.finish&&!row.finish&&!row.issue&&repairDone(row);
    });
  }
  function guard(){
    if(!isFieldAccessCurrent(current.current.verifiedAt,Date.now()))throw Error("Actualisez les réparations en ligne.");
  }
  async function change(row:Repair,patch:Partial<Repair>){
    guard();
    const id=row.work.id;
    if(!owner||row.work.technicianId!==owner||!current.current.visible.includes(id))throw Error("Réparation inaccessible.");
    const live=current.current.items[id];
    if(repairDone(live)&&!live.issue)throw Error("Les travaux sont déjà terminés.");
    await save(updateRepair(current.current,{...live,...patch}));
  }
  function note(row:Repair,value:string){
    if(isFieldAccessCurrent(current.current.verifiedAt,Date.now()))
      void change(row,{note:value}).catch(error=>report(error.message));
  }
  const rows=isFieldAccessCurrent(book.verifiedAt,Date.now())?book.visible.map(id=>book.items[id]):[];
  return {enabled,rows,open,clear,change,note,sync,guard};
}

export function FieldRepairs({repairs,busy,task,wake,assertAccess,online}:{
  repairs:ReturnType<typeof useRepairBook>;busy:boolean;online:boolean;assertAccess:()=>void;
  task:(action:()=>Promise<void>)=>Promise<void>;wake:()=>void;
}){
  const [history,setHistory]=useState(false);
  const [selected,setSelected]=useState("");
  const active=repairs.rows.filter(row=>!repairDone(row)||row.issue||repairPending(row));
  const rows=history?repairs.rows:active;
  function action(row:Repair,change:()=>Partial<Repair>,send=false){
    let saved=false;
    void task(async()=>{
      assertAccess();
      await repairs.change(row,change());
      saved=true;
    }).then(()=>{if(saved&&send)wake();});
  }
  function photo(row:Repair,camera:boolean){
    void task(async()=>{
      assertAccess();
      const proof=await takeFieldPhoto(camera,()=>{assertAccess();repairs.guard();});
      if(!proof)return;
      await repairs.change(row,{proof});
      if(row.proof&&!row.proof.received)await discardPhoto(row.proof.file).catch(()=>{});
    });
  }
  return <>
    <Section title="Mes réparations" meta={String(rows.length)}/>
    {!rows.length&&<EmptyState icon="check" title="Aucune réparation en cours"
      text={repairs.rows.some(row=>row.work.status==="READY_FOR_REVIEW")
        ?"Votre responsable doit vérifier les travaux transmis."
        :"Les interventions affectées par votre responsable apparaîtront ici."}/>}
    {rows.map(row=>{
      const {work}=row;
      const expanded=selected===work.id||(!selected&&rows.length===1);
      const started=!!row.start||work.status==="IN_PROGRESS";
      const editable=started&&!row.finish&&!row.issue&&!repairDone(row);
      return <View style={[s.card,s.inner]} key={work.id}>
        <Pressable accessibilityRole="button" accessibilityState={{expanded}} style={s.row}
          onPress={()=>setSelected(expanded?"none":work.id)}>
          <View style={[s.grow,{gap:6}]}>
            {work.plannedFor&&<Micro color={p.blue}>{new Date(work.plannedFor).toLocaleString("fr-FR",{
              weekday:"short",day:"numeric",month:"short",hour:"2-digit",minute:"2-digit",timeZoneName:"short"}).toLocaleUpperCase("fr")}</Micro>}
            <Text style={s.heading}>{work.equipmentName}</Text>
            <Text style={s.sub}>{work.siteName} · Priorité {priority[work.priority]}</Text>
            <View style={{alignSelf:"flex-start"}}><Chip label={row.issue?"En conflit":repairPending(row)?"En attente":status[work.status]}/></View>
          </View>
          <View style={expanded&&{transform:[{rotate:"90deg"}]}}><Icon name="next" color={p.blue}/></View>
        </Pressable>
        {expanded&&<>
          <Text style={s.bold}>Consignes</Text>
          <Text style={s.body}>{work.instruction}</Text>
          {row.issue&&<>
            <Info text={row.issue} icon="alert"/>
            {!repairDone(row)&&<Button label="Reprendre avec la version du portail" disabled={busy||!online}
              action={()=>action(row,()=>({issue:undefined,start:undefined,finish:undefined}))}/>}
          </>}
          {!row.issue&&!row.start&&work.status==="ASSIGNED"&&<Button label="Démarrer la réparation" disabled={busy}
            action={()=>action(row,()=>({start:{id:randomUUID(),revision:work.revision}}),true)}/>}
          {editable?<TextInput multiline value={row.note} accessibilityLabel="Compte rendu des travaux"
            placeholder="Décrivez les travaux réalisés" maxLength={3000} editable={!busy}
            style={[s.body,s.input,{minHeight:106,textAlignVertical:"top"}]} onChangeText={text=>repairs.note(row,text)}/>:
            (row.note||work.result)?<><Text style={s.bold}>Travaux réalisés</Text>
              <Text style={s.body}>{work.result||row.note}</Text></>:null}
          {row.proof&&<PhotoView photo={{...row.proof,marks:[]}}/>}
          {editable&&<>
            {!row.proof?.received&&<>
              <Text style={s.bold}>{row.proof?"Remplacer la photo":"Photo après intervention"}</Text>
              <View style={s.row}>
                <View style={s.grow}><Button label="Photo" icon="camera" disabled={busy} secondary action={()=>photo(row,true)}/></View>
                <View style={s.grow}><Button label="Galerie" icon="files" disabled={busy} secondary action={()=>photo(row,false)}/></View>
              </View>
            </>}
            <Text style={s.sub}>Un compte rendu et une photo sont nécessaires pour la vérification.</Text>
            <Button label="Terminer la réparation" disabled={busy||!row.note.trim()||!row.proof}
              action={()=>action(row,()=>submitRepair(row,randomUUID),true)}/>
          </>}
          {row.finish&&!row.issue&&<Info icon="sync" text="Compte rendu enregistré. L’envoi reprendra automatiquement."/>}
        </>}
      </View>;
    })}
    {repairs.rows.length>active.length&&<Button secondary label={history?"Masquer les travaux terminés":"Voir les travaux terminés"}
      action={()=>setHistory(!history)}/>}
  </>;
}
