import React, {useState} from "react";
import {Pressable, StyleSheet, Text, View} from "react-native";
import {groupFieldRounds, isActionable, type RemoteMission, type RemoteStatus} from "./fieldIndex";
import {Icon} from "./Art";
import {Bar, Chip, Micro, Section, s, p} from "./ui";

const display:Record<RemoteStatus,string>={ASSIGNED:"Affectée",IN_PROGRESS:"En cours",CORRECTION_REQUIRED:"À corriger",
  PENDING_REVIEW:"En validation",APPROVED:"Approuvée",CANCELLED:"Annulée"};
type Status={saved:boolean;state?:"queued"|"conflict"|"received"};

export function FieldRounds({missions, stateOf, open, busy, online, preparing}:{
  missions:Iterable<RemoteMission>;
  stateOf:(mission:RemoteMission)=>Status;
  open:(id:string)=>void;
  busy:boolean;
  online:boolean;
  preparing:string;
}){
  const rounds=groupFieldRounds(missions);
  const [toggles,setToggles]=useState<Record<string,boolean>>({});
  const [archive,setArchive]=useState(false);
  const completed=(round:typeof rounds[number])=>!round.remaining&&!round.stops.some(item=>{
    const state=stateOf(item).state;
    return state==="queued"||state==="conflict";
  });
  const history=rounds.filter(completed);
  const visible=rounds.filter(r=>archive||!completed(r));
  return <>
    <Section title="Mes tournées" meta={String(rounds.length)}/>
    {!visible.length&&<Text style={s.sub}>Toutes les étapes sont terminées ou en validation.</Text>}
    {visible.map((round,i)=>{
      const {stops,id}=round;
      const available=stops.filter(isActionable).filter(item=>stateOf(item).saved).length;
      const ready=round.remaining===available;
      const checked=stops.filter(item=>item.status==="APPROVED"||item.status==="PENDING_REVIEW"||
        stateOf(item).state==="queued").length;
      const expanded=toggles[id]??i===0;
      return <View key={id} style={[s.card,s.inner]}>
        <Pressable accessibilityRole="button" accessibilityState={{expanded}}
          onPress={()=>setToggles(old=>({...old,[id]:!expanded}))} style={s.row}>
          <View style={[s.grow,{gap:5}]}>
            <Micro color={p.blue}>{new Date(round.dueAt).toLocaleString("fr-FR",{
              weekday:"short",day:"numeric",month:"short",hour:"2-digit",minute:"2-digit",timeZoneName:"short"}).toLocaleUpperCase("fr")}</Micro>
            <Text style={s.heading}>{round.name}</Text>
            <Text style={s.sub}>{round.siteName}</Text>
          </View>
          <View style={expanded&&{transform:[{rotate:"90deg"}]}}><Icon name="next" color={p.blue}/></View>
        </Pressable>
        <View style={{gap:7}}>
          <View style={s.between}>
            <Text style={s.sub}>Étapes contrôlées</Text>
            <Text style={[s.sub,{fontWeight:"700",color:p.ink}]}>{checked} / {stops.length}</Text>
          </View>
          <Bar value={checked} total={stops.length} label="Étapes contrôlées"/>
        </View>
        {round.remaining>0&&<>
          <View style={s.row}>
            <Icon name={ready?"check":online?"sync":"offline"} color={ready?p.green:p.quiet} size={17}/>
            <Text style={[s.sub,s.grow]}>{ready?"Disponible hors ligne":
              available+" / "+round.remaining+" sur cet appareil"+(preparing&&stops.some(m=>m.id===preparing)?" · Préparation…":"")}</Text>
          </View>
        </>}
        {expanded&&stops.map((item,index)=>{
          const {saved,state}=stateOf(item);
          const disabled=busy||(!saved&&!online);
          const label=state==="conflict"?"En conflit":state==="queued"?"En attente":display[item.status];
          return <Pressable key={item.id} accessibilityRole="button" accessibilityState={{disabled}}
            disabled={disabled} style={({pressed})=>[styles.stop,pressed&&{opacity:0.65}]}
            onPress={()=>open(item.id)}>
            <View style={styles.number}><Text style={styles.index}>{String(item.stopNumber??index+1).padStart(2,"0")}</Text></View>
            <View style={[s.grow,{gap:6}]}>
              <Text style={s.bold}>{item.equipmentName}</Text>
              <Text style={s.sub}>{[item.equipmentCode,saved?(ready&&isActionable(item)&&item.equipmentCode?null:"Sur cet appareil"):preparing===item.id?"Téléchargement…":
                online?"Télécharger et ouvrir":"Connexion nécessaire"].filter(Boolean).join(" · ")}</Text>
              <View style={{alignSelf:"flex-start"}}><Chip label={label}/></View>
            </View>
            <Icon name={saved?"next":online?"cloud":"offline"} color={disabled?p.quiet:p.blue}/>
          </Pressable>;
        })}
      </View>;
    })}
    {history.length>0&&<Pressable accessibilityRole="button" style={s.hit} onPress={()=>setArchive(!archive)}>
      <Text style={[s.bold,{color:p.blue}]}>{archive?"Masquer les tournées terminées":"Voir les tournées terminées ("+history.length+")"}</Text>
    </Pressable>}
  </>;
}

const styles=StyleSheet.create({
  stop:{flexDirection:"row",alignItems:"center",gap:12,borderTopWidth:1,borderColor:p.line,paddingTop:15},
  number:{backgroundColor:p.tint,borderRadius:11,width:36,height:36,alignItems:"center",justifyContent:"center"},
  index:{fontSize:14,fontWeight:"700",color:p.blue,fontVariant:["tabular-nums"]},
});
