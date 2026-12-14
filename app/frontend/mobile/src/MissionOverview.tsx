import React from "react";
import {
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import type { usePortalSync } from "./usePortalSync";
import { FieldTransferNote, transferLabel, type FieldNotice } from "./SyncStatus";
import { Bridge } from "./Bridge";
import { Icon } from "./Art";
import { count, editable, type Mission } from "./model";
import {
  Bar,
  Button,
  Chip,
  Micro,
  MissionRow,
  Plate,
  Section,
  p,
  s,
} from "./ui";

export function MissionOverview({
  missions,
  open,
  create, portal, queue, connectField, fieldNotice,
}: {
  portal: ReturnType<typeof usePortalSync>;
  queue: () => void;
  connectField?: () => void;
  fieldNotice?: FieldNotice;
  missions: Mission[];
  open: (id: string) => void;
  create: () => void;
}) {
  const agenda = missions
    .filter(editable)
    .sort((a,b)=>(a.plannedDate+a.time).localeCompare(b.plannedDate+b.time));
  const featured = agenda.find((m) => m.stage === "En cours") ?? agenda[0];
  const next = agenda.filter((m) => m !== featured);
  const corrections = missions.filter((m) => m.stage === "À corriger");
  const last = missions.findLast(m=>m.stage==="Terminée localement");
  const date = new Date().toLocaleDateString("fr-FR", {
    weekday: "long", day: "numeric", month: "long",
  });
  return (
    <>
      <View style={{ gap: 7 }}>
        <Micro color={p.blue}>{date.toLocaleUpperCase("fr-FR")}</Micro>
        <Text accessibilityRole="header" style={s.title}>
          Mes missions
        </Text>
      </View>
      <FieldTransferNote notice={fieldNotice}/>
      {featured ? (
        <View style={styles.featureCard}>
          <Plate m={featured} />
          <View style={styles.feature}>
            <View style={s.between}>
              <Chip label={featured.stage} />
              <View style={s.row}>
                <Icon name="clock" color={p.quiet} size={15} />
                <Text style={s.sub}>{featured.time}</Text>
              </View>
            </View>
            <View style={{ gap: 3 }}>
              <Text accessibilityRole="header" style={styles.featureTitle}>{featured.title}</Text>
              <Text style={s.sub}>{featured.zone}</Text>
            </View>
            <View style={{ gap: 7 }}>
              <Text style={styles.progress}>
                {count(featured)} sur {featured.controls.length} contrôles
              </Text>
              <Bar value={count(featured)} total={featured.controls.length} />
            </View>
            <Button
              label={
                featured.stage === "En cours"
                  ? "Reprendre la mission"
                  : "Consulter la mission"
              }
              action={() => open(featured.id)}
            />
          </View>
        </View>
      ) : (
        <View style={s.card}>
          <View style={{width:"100%",aspectRatio:360/132}}><Bridge/></View>
          <View style={styles.empty}>
            <Text accessibilityRole="header" style={s.heading}>{connectField?"Aucune inspection locale en cours":"Aucune mission en cours"}</Text>
            <Text style={[s.sub,{textAlign:"center"}]}>Créez une inspection pour commencer votre relevé, même hors connexion.</Text>
          </View>
        </View>
      )}
      <Button secondary={Boolean(featured)} label="Nouvelle inspection" icon="plus" action={create} />
      {connectField && <Button secondary icon="book" label="Mes tournées" action={connectField}/>}
      {last && !featured && <View style={s.section}>
        <Section title="Dernière inspection"/>
        <View style={[s.card,styles.agenda]}>
          <MissionRow m={last} action={()=>open(last.id)}/>
          <Pressable accessibilityRole="button" onPress={queue} style={[s.between,styles.ruled,{paddingVertical:12}]}>
            <Chip label={transferLabel(last,portal)}/>
            <View style={s.row}><Text style={[s.sub,{color:p.blue}]}>Voir les envois</Text><Icon name="next" size={16} color={p.blue}/></View>
          </Pressable>
        </View>
      </View>}
      {!!next.length && (
        <View style={s.section}>
          <Section
            title="Au programme"
            meta={next.length + (next.length === 1 ? " mission" : " missions")}
          />
          <View style={[s.card, styles.agenda]}>
            {next.map((item, index) => (
              <View key={item.id} style={index > 0 && styles.ruled}>
                <MissionRow m={item} action={() => open(item.id)} />
              </View>
            ))}
          </View>
        </View>
      )}
      {!!corrections.length && (
        <View style={s.section}>
          <Section title="À corriger" />
          {corrections.map((item) => (
            <Pressable
              key={item.id}
              accessibilityRole="button"
              onPress={() => open(item.id)}
              style={({ pressed }) => [styles.correction, pressed && { opacity: 0.65 }]}
            >
              <Icon name="flag" color={p.rust} />
              <View style={s.grow}>
                <Text style={s.bold}>{item.title}</Text>
                <Text style={s.sub}>Retour du superviseur · {item.code}</Text>
              </View>
              <Icon name="next" size={17} />
            </Pressable>
          ))}
        </View>
      )}
    </>
  );
}
const styles = StyleSheet.create({
  empty: {alignItems:"center",paddingHorizontal:22,paddingVertical:22,gap:7},
  featureCard: {
    overflow:"hidden",
    backgroundColor: p.white,
    borderRadius: 18,
    borderColor: p.line,
    borderWidth: 1,
    boxShadow: "0px 5px 18px rgba(20, 38, 67, 0.08)",
  },
  feature: { padding: 16, paddingTop: 14, gap: 13 },
  featureTitle: {
    fontSize: 24,
    lineHeight: 29,
    letterSpacing: -0.55,
    fontWeight: "800",
    color: p.ink,
  },
  progress: { color: p.quiet, fontSize: 12, fontWeight: "600" },
  agenda: { paddingHorizontal: 13 },
  ruled: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: p.line },
  correction: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: p.peach,
    borderRadius: 18,
    padding: 14,
  },
});
