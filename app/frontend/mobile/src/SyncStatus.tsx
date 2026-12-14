import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import type { Connection } from "./autoSync";
import { Icon, type IconName } from "./Art";
import { sameAccount } from "./portalSync";
import type { usePortalSync } from "./usePortalSync";
import type { Mission } from "./model";
import { p, s } from "./ui";

type Portal = ReturnType<typeof usePortalSync>;
export const connectionLabel: Record<Connection, string> = {
  offline: "Hors ligne", wifi: "Wi-Fi", cellular: "Données mobiles", online: "En ligne", unknown: "Réseau à vérifier",
};
const networkIcon: Record<Connection, IconName> = {
  offline: "offline", wifi: "wifi", cellular: "signal", online: "cloud", unknown: "sync",
};

const messages = {
  pending: "Envois terrain en attente. Reprise au retour du réseau.",
  sending: "Envoi des données terrain en cours…",
  retry: "Envoi terrain interrompu. Nouvel essai automatique prévu.",
  done: "Le portail a reçu les envois terrain.",
  review: "Ouvrez Mes tournées pour vérifier un envoi.",
  expired: "Reconnectez-vous dans Mes tournées pour reprendre les envois.",
};
export type FieldNotice = keyof typeof messages;

export function FieldTransferNote({notice}:{notice?:FieldNotice}) {
  if (!notice) return null;
  const warning = notice==="review" || notice==="expired";
  const color = warning ? p.rust : notice==="done" ? p.green : p.blue;
  return <View style={[s.row,styles.transfer,{backgroundColor:warning?p.peach:notice==="done"?p.mint:p.tint}]}>
    <Icon name={warning?"alert":notice==="done"?"check":notice==="sending"?"sync":"clock"} color={color} size={19}/>
    <Text accessibilityLiveRegion="polite" style={[s.sub,s.grow,{color}]}>{messages[notice]}</Text>
  </View>;
}

export function NetworkLabel({connection}: {connection: Connection}) {
  const color = connection === "offline" ? p.rust : p.blue;
  return <View style={[s.row, {gap: 5}]}>
    <Icon name={networkIcon[connection]} size={16} color={color}/>
    <Text style={[styles.status, {color}]}>{connectionLabel[connection]}</Text>
  </View>;
}

export function transferLabel(m: Mission, portal: Portal) {
  if (m.portalReceipt) return "Synchronisé";
  if (m.uploadIssue) return "En échec";
  if (!m.destination) return "Sur cet appareil";
  if (!portal.target || portal.needsLogin || !sameAccount(m.destination, portal.target)) return "Compte requis";
  if (portal.sending === m.id) return "En transfert";
  return "En attente";
}

export function SyncStatus({portal, pending, storageIssue, open}: {
  portal: Portal; pending: Mission[]; storageIssue: boolean; open: () => void;
}) {
  const issue = storageIssue || portal.needsLogin || pending.some(m => m.uploadIssue || transferLabel(m, portal) === "Compte requis");
  const offline = portal.connection === "offline";
  const label = storageIssue ? "Stockage" : portal.restoring ? "Ouverture…" : issue ? "À vérifier" :
    offline ? "Hors ligne" : portal.sending ? "Envoi…" : pending.length ? pending.length + " en attente" :
    portal.target ? "À jour" : "Carnet local";
  const color = issue || offline ? p.rust : portal.target ? p.green : p.quiet;
  const icon = issue ? "alert" : offline ? "offline" : portal.sending ? "sync" : pending.length ? "clock" : portal.target ? "cloud" : "book";
  return <Pressable accessibilityRole="button" accessibilityLabel={"Envois du carnet local · " + label}
    onPress={open} style={({pressed})=>[s.hit, pressed && {opacity:.6}]}>
    <View style={[styles.pill, {backgroundColor:issue || offline ? p.peach : portal.target ? p.mint : p.gray}]}>
      <Icon name={icon} color={color} size={15}/>
      <Text style={[styles.status, {color}]} accessibilityLiveRegion="polite">{label}</Text>
    </View>
  </Pressable>;
}

const styles = StyleSheet.create({
  transfer: {padding:12, borderRadius:12},
  pill: {flexDirection:"row", alignItems:"center", gap:5, borderRadius:20, paddingHorizontal:9, paddingVertical:6},
  status: {fontWeight:"600", fontSize:12},
});
