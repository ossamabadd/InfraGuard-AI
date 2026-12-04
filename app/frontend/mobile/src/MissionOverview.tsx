import React from "react";
import {
  ImageBackground,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Icon } from "./Art";
import { count, editable, site, type Mission } from "./model";
import {
  Bar,
  Button,
  Chip,
  Info,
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
  reports,
}: {
  missions: Mission[];
  open: (id: string) => void;
  reports: () => void;
}) {
  const agenda = missions
    .filter(editable)
    .sort((a, b) => a.time.localeCompare(b.time));
  const featured = agenda.find((m) => m.stage === "En cours") ?? agenda[0];
  const next = agenda.filter((m) => m !== featured);
  const corrections = missions.filter((m) => m.stage === "À corriger");
  const date = new Date(
    (featured ?? missions[0]).plannedDate + "T12:00:00",
  ).toLocaleDateString("fr-FR", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  return (
    <>
      <View style={{ gap: 6 }}>
        <Micro color={p.rust}>{date.toLocaleUpperCase("fr-FR")}</Micro>
        <Text accessibilityRole="header" style={s.title}>
          Mes missions
        </Text>
        <View style={s.row}>
          <Icon name="pin" size={15} color={p.green} />
          <Text style={s.sub}>{site}</Text>
        </View>
      </View>
      {featured ? (
        <View style={s.card}>
          {featured.kind === "footing" ? (
            <ImageBackground
              source={require("../assets/sample-footing.png")}
              resizeMode="cover"
              imageStyle={{ width: "100%", height: "100%" }}
              style={styles.photo}
            >
              <View style={styles.photoLabel}>
                <Icon name="target" size={15} color="#fff" />
                <Text style={[s.mono, { color: "#fff" }]}>{featured.code}</Text>
              </View>
            </ImageBackground>
          ) : (
            <Plate m={featured} />
          )}
          <View style={styles.feature}>
            <View style={s.between}>
              <Micro color="#d9e2df">MISSION M-{featured.id}</Micro>
              <Chip label={featured.stage} />
            </View>
            <View>
              <Text style={styles.featureTitle}>{featured.title}</Text>
              <Text style={styles.light}>{featured.zone}</Text>
            </View>
            <View style={s.between}>
              <Text style={styles.light}>
                {count(featured)} / {featured.controls.length} contrôles
              </Text>
              <View style={s.row}>
                <Icon name="clock" color="#cbd6d6" size={15} />
                <Text style={styles.light}>{featured.time}</Text>
              </View>
            </View>
            <Bar
              value={count(featured)}
              total={featured.controls.length}
              dark
            />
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
        <View style={s.section}>
          <Info
            icon="check"
            text="Toutes les missions de la tournée sont terminées. Retrouvez vos inspections dans les dossiers."
          />
          <Button label="Consulter mes dossiers" action={reports} />
        </View>
      )}
      {!!next.length && (
        <View>
          <Section
            title="Au programme"
            meta={next.length + (next.length === 1 ? " MISSION" : " MISSIONS")}
          />
          {next.map((item) => (
            <View key={item.id} style={styles.ruled}>
              <MissionRow m={item} action={() => open(item.id)} />
            </View>
          ))}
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
              style={styles.correction}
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
  photo: {
    height: 146,
    justifyContent: "flex-end",
    alignItems: "flex-start",
    padding: 12,
    backgroundColor: p.grid,
  },
  photoLabel: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "#193247e8",
    borderRadius: 5,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  feature: { backgroundColor: p.ink, padding: 16, gap: 10 },
  featureTitle: {
    fontFamily: "BarlowSemi",
    fontSize: 32,
    lineHeight: 35,
    color: p.white,
  },
  light: { color: "#d4dddb", fontSize: 13, lineHeight: 18 },
  ruled: { borderBottomWidth: 1, borderColor: p.line },
  correction: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: p.peach,
    borderRadius: 8,
    padding: 14,
  },
});
