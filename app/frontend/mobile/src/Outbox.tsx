import React from "react";
import { Platform, StyleSheet, Text, View } from "react-native";
import type { Mission } from "./model";
import { ExportDossierButton } from "./ExportDossierButton";
import { Button, Chip, EmptyState, Entry, Info, Section, p, s } from "./ui";
import { NetworkLabel, transferLabel } from "./SyncStatus";
import { portalConfigured, type usePortalSync } from "./usePortalSync";
import { sameAccount } from "./portalSync";
import { DeviceCode } from "./DeviceCode";
import { Icon } from "./Art";

type Portal = ReturnType<typeof usePortalSync>;
const timestamp = (time: number) => new Date(time).toLocaleString("fr-FR", {
  day:"numeric",month:"short",hour:"2-digit",minute:"2-digit",
});

function LinkPanel({portal, pending}: {portal: Portal; pending: number}) {
  const offline = portal.connection === "offline";
  const linked = !!portal.target;
  const active = linked && !portal.needsLogin;
  const explanation = !portalConfigured ? (Platform.OS === "web"
    ? "Exportez le fichier, puis importez-le dans Dossiers Expo sur le portail."
    : "Cette version conserve les dossiers sur le téléphone. Configurez l’API et Keycloak pour activer la synchronisation.") :
    !linked ? "Liez votre compte et choisissez un site. Les dossiers terminés partiront par Wi-Fi ou données mobiles, y compris en arrière-plan si le système le permet." :
    offline ? "Les dossiers restent sur le téléphone. L’envoi reprendra dès le retour du Wi-Fi ou des données mobiles." :
    portal.phase === "retry" ? "Portail indisponible. Une nouvelle tentative est prévue automatiquement." :
    portal.sending ? "Envoi des contrôles, photos et positions GPS…" :
    pending ? "Les dossiers en attente seront envoyés automatiquement par Wi-Fi ou données mobiles." :
    "Les prochains dossiers terminés seront envoyés automatiquement par Wi-Fi ou données mobiles.";
  return <View style={[s.card,s.inner]}>
    <View style={s.row}>
      <View style={styles.tile}><Icon name={linked ? "sync" : "book"} color={p.blue} size={22}/></View>
      <View style={[s.grow,{gap:2}]}>
        <Text style={s.bold}>{portal.restoring ? "Ouverture du portail…" : linked ? portal.siteName :
          portalConfigured ? "Synchronisation automatique" : "Carnet local"}</Text>
        <Text style={s.sub}>{active ? "Site de destination" : linked ? "Session à renouveler" :
          portalConfigured ? "Compte à lier" : "Export manuel"}</Text>
      </View>
    </View>
    {!portal.restoring && !portal.device && !portal.choice && !portal.needsLogin &&
      <Text style={s.sub} accessibilityLiveRegion="polite">{explanation}</Text>}
    {!!portal.issue && <Info icon="alert" text={portal.issue}/>}
    {portalConfigured && !portal.restoring && !portal.device && !portal.choice &&
      <Button secondary={active} disabled={portal.busy || offline} icon={linked ? "person" : "sync"}
        label={portal.busy ? "Connexion…" : linked ? (portal.needsLogin ? "Reconnecter le compte du portail" :
          "Changer de site ou de compte") : "Lier le portail"} action={()=>void portal.connect()}/>}
    {portal.device && <DeviceCode device={portal.device}/>}
    {portal.choice && <>
      <Text style={s.body}>Choisissez le site qui recevra les dossiers sans destination et vos prochaines inspections.</Text>
      {portal.choice.sites.map(site => <Button key={site.id} icon="pin" label={site.name} disabled={portal.busy}
        action={()=>void portal.selectSite(site)}/>)}
    </>}
    {(portal.device || portal.choice) && <Button label="Annuler" icon="close" secondary
      disabled={!!portal.choice && portal.busy} action={portal.cancel}/>}
  </View>;
}

export function Outbox({missions, open, portal}: {missions: Mission[]; open: (id:string)=>void; portal: Portal}) {
  const completed = missions.filter(m => m.stage === "Terminée localement").reverse();
  const waiting = completed.filter(m=>!m.portalReceipt && (m.destination || m.uploadIssue));
  const local = completed.filter(m=>!m.portalReceipt && !m.destination && !m.uploadIssue);
  const done = completed.filter(m=>m.portalReceipt).sort((a,b)=>(b.syncedAt??0)-(a.syncedAt??0));
  const sections = [["À envoyer",waiting],["Dossiers locaux",local],["Synchronisés",done]] as const;
  return <>
    <View style={s.between}>
      <Text accessibilityRole="header" style={s.title}>Envois</Text>
      <NetworkLabel connection={portal.connection}/>
    </View>
    <LinkPanel portal={portal} pending={waiting.length}/>
    {!completed.length && <EmptyState icon="files" title="Aucun dossier terminé"
      text="Terminez une inspection pour retrouver son dossier ici."/>}
    {sections.map(([title,items])=>items.length ? <View key={title} style={s.section}>
      <Section title={title} meta={String(items.length)}/>
      {items.map(item=>{
        const label=transferLabel(item,portal);
        return <View key={item.id} style={[s.card,s.inner,{gap:4}]}>
          <View style={[s.between,{flexWrap:"wrap"}]}>
            <Chip label={label}/>
            <Text style={s.sub}>{item.syncedAt ? timestamp(item.syncedAt) : item.time}</Text>
          </View>
          <Entry title={item.title} sub={[item.code, item.destinationName || item.zone].join(" · ")}
            icon="files" action={()=>open(item.id)}/>
          {label==="Compte requis" && !portal.needsLogin && <Info icon="person" text="Reconnectez le compte associé à ce dossier pour l’envoyer."/>}
          {!!item.uploadIssue && <Info icon="alert" text={item.uploadIssue}/>}
          {item.uploadIssue && portal.target && sameAccount(item.destination,portal.target) &&
            <Button secondary icon="sync" label="Réessayer" disabled={portal.busy || portal.needsLogin}
              action={()=>void portal.retry(item)}/>}
          {!item.portalReceipt && !item.destination && <ExportDossierButton mission={item}/>}
        </View>;
      })}
    </View> : null)}
  </>;
}
const styles = StyleSheet.create({
  tile:{width:44,height:44,borderRadius:13,backgroundColor:p.tint,justifyContent:"center",alignItems:"center"},
});
