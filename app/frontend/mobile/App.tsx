import React, { useEffect, useRef, useState } from "react";
import {
  BackHandler,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { useFonts } from "expo-font";
import { BarlowCondensed_700Bold } from "@expo-google-fonts/barlow-condensed/700Bold";
import { BarlowCondensed_600SemiBold } from "@expo-google-fonts/barlow-condensed/600SemiBold";
import { useNotebook } from "./src/useNotebook";
import { MissionOverview } from "./src/MissionOverview";
import { Outbox } from "./src/Outbox";
import { PositionField, positionLabel } from "./src/PositionField";
import { photoUri, releaseUri } from "./src/media";
import { Brand, Icon, type IconName } from "./src/Art";
import {
  complete,
  count,
  editable,
  acknowledgeDemoStep,
  enqueue,
  fieldKit,
  initialMissions,
  site,
  type Answer,
  type Control,
  type Mission,
} from "./src/model";
import {
  Bar,
  Button,
  Chip,
  Entry,
  Field,
  Info,
  Micro,
  MissionRow,
  Option,
  Plate,
  Section,
  Title,
  p,
  s,
} from "./src/ui";
import { Evidence, PhotoReport } from "./src/Evidence";

type Screen =
  | "missions"
  | "reports"
  | "queue"
  | "profile"
  | "welcome"
  | "detail"
  | "history"
  | "checklist"
  | "control"
  | "evidence"
  | "summary"
  | "receipt"
  | "prepare"
  | "conflict"
  | "reset";
type Route = { screen: Screen; id?: string; index?: number };
const tabs: { screen: Screen; title: string; icon: IconName }[] = [
  { screen: "missions", title: "Missions", icon: "book" },
  { screen: "reports", title: "Dossiers", icon: "files" },
  { screen: "queue", title: "Envois", icon: "sync" },
];
export default function App() {
  const [fonts, error] = useFonts({
    BarlowBold: BarlowCondensed_700Bold,
    BarlowSemi: BarlowCondensed_600SemiBold,
  });
  return (
    <SafeAreaProvider>{(fonts || error) && <Notebook />}</SafeAreaProvider>
  );
}
function Notebook() {
  const { missions, change, ready, storageIssue, retry } = useNotebook();
  const [stack, setStack] = useState<Route[]>([{ screen: "missions" }]);
  const [online, setOnline] = useState(false);
  const [reportFilter, setReportFilter] = useState("Tous");
  const [search, setSearch] = useState("");
  const [submitIssue, setSubmitIssue] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const routeVersion = useRef(0);
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const current = stack[stack.length - 1];
  const { screen } = current;
  const m = missions.find((item) => item.id === current.id) ?? missions[0];
  const index = current.index ?? 0,
    c = m.controls[index];
  const queued = missions.filter(
    (item) => item.stage === "Terminée localement",
  );
  const isRoot = tabs.some((t) => t.screen === screen);
  useEffect(() => {
    if (!ready || !online || storageIssue) return;
    const active = missions.find((item) => item.transfer === "En transfert");
    if (!active) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      const pending = active.controls
        .flatMap((c) => c.photos)
        .find((p) => !p.received);
      let available = true;
      if (pending?.file) {
        try {
          releaseUri(await photoUri(pending.file));
        } catch {
          available = false;
        }
      }
      if (!cancelled)
        void change((list) =>
          list.map((item) =>
            item.id === active.id && item.transfer === "En transfert"
              ? available
                ? acknowledgeDemoStep(item)
                : { ...item, transfer: "En échec" }
              : item,
          ),
        );
    }, 850);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [missions, online, ready, storageIssue, change]);
  useEffect(() => {
    routeVersion.current++;
    setSubmitIssue("");
    scroll.current?.scrollTo({ y: 0, animated: false });
  }, [screen, current.id, current.index]);
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (stack.length <= 1) return false;
      setStack((old) => old.slice(0, -1));
      return true;
    });
    return () => sub.remove();
  }, [stack.length]);
  function go(next: Screen, id = current.id, i?: number) {
    setStack((old) => [...old, { screen: next, id, index: i }]);
  }
  function root(next: Screen) {
    setStack([{ screen: next }]);
  }
  function back() {
    setStack((old) =>
      old.length > 1 ? old.slice(0, -1) : [{ screen: "missions" }],
    );
  }
  function update(id: string, edit: (old: Mission) => Mission) {
    return change((list) =>
      list.map((item) => (item.id === id ? edit(item) : item)),
    );
  }
  function editControl(
    patch: Partial<Control> | ((old: Control) => Partial<Control>),
  ) {
    return update(m.id, (old) =>
      editable(old)
        ? {
            ...old,
            stage: "En cours",
            controls: old.controls.map((v, i) =>
              i === index
                ? { ...v, ...(typeof patch === "function" ? patch(v) : patch) }
                : v,
            ),
          }
        : old,
    );
  }
  function start() {
    if (m.stage === "Affectée" || m.stage === "À corriger")
      update(m.id, (old) => ({
        ...old,
        stage: "En cours",
        transfer: "À jour",
      }));
    go("checklist", m.id);
  }
  function synchronize() {
    if (!online || storageIssue) return;
    void change((list) =>
      list.map((item) =>
        item.stage === "Terminée localement" &&
        (item.transfer === "En attente" || item.transfer === "En échec")
          ? { ...item, transfer: "En transfert" }
          : item,
      ),
    );
  }
  function connection(value: boolean) {
    setOnline(value);
    if (!value)
      void change((list) =>
        list.map((item) =>
          item.transfer === "En transfert"
            ? { ...item, transfer: "En échec" }
            : item,
        ),
      );
  }
  async function finish() {
    if (submitting || !editable(m)) return;
    const version = routeVersion.current;
    setSubmitting(true);
    setSubmitIssue("");
    try {
      for (const photo of m.controls.flatMap((control) => control.photos)) {
        if (photo.file) releaseUri(await photoUri(photo.file));
      }
      if (version !== routeVersion.current) return;
      const saved = await update(m.id, enqueue);
      if (saved && version === routeVersion.current) go("receipt", m.id);
    } catch {
      if (version === routeVersion.current)
        setSubmitIssue(
          "Une photo est introuvable. Rouvrez le contrôle et rattachez la preuve.",
        );
    } finally {
      setSubmitting(false);
    }
  }
  function openMission(id: string) {
    go("detail", id);
  }
  const history = m.kit?.history ?? [];
  const progress = (item: Mission) =>
    `${count(item)} / ${item.controls.length} contrôles`;
  function sectionContent() {
    switch (screen) {
      case "missions":
        return (
          <MissionOverview
            missions={missions}
            open={openMission}
            reports={() => root("reports")}
          />
        );
      case "detail":
        return (
          <>
            <Title
              over={"MISSION M-" + m.id}
              title={m.title}
              sub={site + " · " + m.zone}
            />
            <View style={s.card}>
              <Plate m={m} />
              <View style={s.inner}>
                <View style={s.between}>
                  <Micro>{m.code}</Micro>
                  <Chip label={m.stage} />
                </View>
                <Field label="Inspectrice" value="Salma El Idrissi" />
                <Field
                  label="Checklist"
                  value={
                    m.kit
                      ? "Inspection visuelle · v" + m.kit.version
                      : "À préparer"
                  }
                />
                <Entry
                  title="Préparation hors ligne"
                  sub={
                    m.prepared ? "Disponible sur cet appareil" : "À télécharger"
                  }
                  icon="book"
                  action={() => go("prepare")}
                />
              </View>
            </View>
            {m.stage === "À corriger" && (
              <Info
                icon="flag"
                text="Note du superviseur de démonstration : précisez l’état de surface et joignez une vue rapprochée."
              />
            )}
            <Button
              label={
                !m.prepared
                  ? "Préparer la mission"
                  : m.stage === "À corriger"
                    ? "Rouvrir pour correction"
                    : m.stage === "Affectée"
                      ? "Démarrer l’inspection"
                      : m.stage === "En cours"
                        ? "Ouvrir la checklist"
                        : "Consulter le dossier"
              }
              action={() =>
                !m.prepared
                  ? go("prepare")
                  : editable(m) || m.stage === "À corriger"
                    ? start()
                    : go("summary")
              }
            />
            <View>
              <Section
                title="Dernières inspections"
                meta={history.length + " DOSSIER(S)"}
              />
              {!m.prepared && (
                <Text style={s.sub}>
                  Préparez le kit pour consulter les archives de cet équipement.
                </Text>
              )}
              {history.map((h, i) => (
                <View style={styles.ruled} key={h.date}>
                  <Entry
                    title={h.date}
                    sub={h.author}
                    icon="files"
                    action={() => go("history", m.id, i)}
                  />
                </View>
              ))}
            </View>
          </>
        );
      case "prepare":
        return (
          <>
            <Title
              over={m.code + "  /  PRÉPARATION"}
              title="Kit hors ligne"
              sub={m.title}
            />
            <View style={[s.card, s.inner]}>
              <Field label="Fiche équipement" value={m.code} />
              <Field
                label="Checklist figée"
                value={"Version " + (m.kit ?? fieldKit(m.kind)).version}
              />
              <Field
                label="Inspections précédentes"
                value={(m.kit ?? fieldKit(m.kind)).history.length + " dossiers"}
              />
              <Field
                label="Disponibilité"
                value={m.prepared ? "Sur cet appareil" : "À télécharger"}
              />
            </View>
            {m.prepared ? (
              <Button label="Retour à la mission" action={back} />
            ) : (
              <>
                <Info text="Enregistrez la fiche, la checklist et les archives du jeu d’exemple sur cet appareil." />
                <Button
                  icon="book"
                  label="Enregistrer le kit hors ligne"
                  action={() => {
                    update(m.id, (old) => ({
                      ...old,
                      prepared: true,
                      kit: fieldKit(old.kind),
                    }));
                  }}
                />
              </>
            )}
          </>
        );
      case "history": {
        const h = history[index];
        return (
          <>
            <Title
              over={m.code + "  /  HISTORIQUE"}
              title="Inspection archivée"
              sub={h.date}
            />
            <Chip label="Approuvée" />
            <View style={[s.card, s.inner]}>
              <Field label="Équipement" value={m.title} />
              <Field label="Inspecteur" value={h.author} />
              <Field label="Modèle" value="Inspection visuelle · v2.0" />
            </View>
            <Section title="Compte rendu" />
            <Text style={s.body}>{h.note}</Text>
          </>
        );
      }
      case "checklist":
        return (
          <>
            <Title
              over={m.code + "  /  CHECKLIST V" + m.kit?.version}
              title="Contrôles terrain"
              sub={m.title}
            />
            <View style={[s.card, s.inner]}>
              <View style={s.between}>
                <Chip label={m.stage} />
                <Text style={s.sub}>{progress(m)}</Text>
              </View>
              <Bar value={count(m)} total={m.controls.length} />
            </View>
            <View>
              {m.controls.map((control, i) => (
                <View key={control.title} style={styles.ruled}>
                  <Entry
                    icon={complete(control) ? "check" : "list"}
                    title={control.title}
                    sub={
                      control.answer === "Défaut" && !complete(control)
                        ? "Défaut · preuve ou description à compléter"
                        : (control.answer ?? "À renseigner")
                    }
                    action={() => go("control", m.id, i)}
                  />
                </View>
              ))}
            </View>
            <Button label="Vérifier le dossier" action={() => go("summary")} />
          </>
        );
      case "control":
        if (!editable(m))
          return (
            <>
              <Title title={c.title} sub={c.prompt} />
              <Chip label={c.answer ?? "À renseigner"} />
              <Text style={s.body}>{c.note}</Text>
              {c.photos.map((photo, i) => (
                <PhotoReport key={photo.id} photo={photo} index={i} />
              ))}
              {c.position && (
                <Text style={s.sub}>{positionLabel(c.position)}</Text>
              )}
            </>
          );
        return (
          <>
            <Title
              over={
                m.code +
                "  /  CONTRÔLE " +
                (index + 1) +
                " SUR " +
                m.controls.length
              }
              title={c.title}
              sub={c.prompt}
            />
            <View style={s.section}>
              <Section title="Résultat" />
              <View style={styles.wrap}>
                {(["Conforme", "Défaut", "Sans objet"] as Answer[]).map((a) => (
                  <Option
                    key={a}
                    label={a}
                    selected={c.answer === a}
                    action={() => editControl({ answer: a })}
                  />
                ))}
              </View>
            </View>
            <View style={s.section}>
              <Section
                title={
                  c.answer === "Défaut" ? "Décrire le défaut" : "Observation"
                }
              />
              <TextInput
                accessibilityLabel="Observation"
                value={c.note}
                multiline
                onChangeText={(note) => editControl({ note })}
                placeholder="Saisir une observation…"
                placeholderTextColor={p.quiet}
                style={[s.body, styles.input]}
              />
            </View>
            <View style={s.section}>
              <Section
                title="Preuve visuelle"
                meta={c.answer === "Défaut" ? "REQUISE" : "FACULTATIVE"}
              />
              {!!c.photos.length && (
                <Text style={s.sub}>{c.photos.length} photo(s) jointe(s)</Text>
              )}
              <Button
                secondary
                icon="camera"
                label={
                  c.photos.length ? "Revoir et annoter" : "Ajouter une photo"
                }
                action={() => go("evidence", m.id, index)}
              />
            </View>
            <PositionField
              key={m.id + "-" + index}
              value={c.position}
              save={(position) => {
                void editControl({ position });
              }}
            />
            <Button label="Retour aux contrôles" icon="check" action={back} />
          </>
        );
      case "evidence":
        return editable(m) ? (
          <Evidence
            key={m.id + "-" + index}
            control={c}
            allowSample={m.kind === "footing"}
            save={editControl}
            back={back}
          />
        ) : (
          <>
            {c.photos.map((photo, i) => (
              <PhotoReport key={photo.id} photo={photo} index={i} />
            ))}
          </>
        );
      case "summary": {
        const done = count(m) === m.controls.length;
        return (
          <>
            <Title
              over={"DOSSIER M-" + m.id}
              title="Revue de l’inspection"
              sub={m.title}
            />
            <View style={[s.card, s.inner]}>
              <Field label="État du dossier" value={m.stage} />
              <Field
                label="État de l’envoi"
                value={
                  m.transfer === "Synchronisé"
                    ? "Réception simulée"
                    : m.transfer
                }
              />
              <Field label="Contrôles complets" value={progress(m)} />
            </View>
            <Section title="Relevé terrain" />
            {m.controls.map((v, i) => (
              <View style={[s.card, s.inner]} key={v.title}>
                <View style={s.between}>
                  <Text style={[s.bold, s.grow]}>{v.title}</Text>
                  <Chip label={v.answer ?? "À renseigner"} />
                </View>
                {!!v.note && <Text style={s.body}>{v.note}</Text>}
                {v.photos.map((photo, i) => (
                  <PhotoReport key={photo.id} photo={photo} index={i} />
                ))}
                {v.position && (
                  <Text style={s.sub}>{positionLabel(v.position)}</Text>
                )}
                {editable(m) && (
                  <Button
                    secondary
                    label={
                      complete(v)
                        ? "Modifier le contrôle"
                        : "Compléter le contrôle"
                    }
                    icon="pen"
                    action={() => go("control", m.id, i)}
                  />
                )}
              </View>
            ))}
            {editable(m) ? (
              <>
                {!done && (
                  <Info text="Chaque contrôle doit avoir une réponse. Pour un défaut, ajoutez une description et une photo." />
                )}
                {!!submitIssue && <Info text={submitIssue} icon="alert" />}
                <Button
                  label={
                    submitting
                      ? "Enregistrement…"
                      : "Terminer et préparer l’envoi"
                  }
                  icon="upload"
                  disabled={!done || submitting || storageIssue}
                  action={() => void finish()}
                />
              </>
            ) : (
              <Button
                secondary
                label="Voir les envois"
                icon="sync"
                action={() => root("queue")}
              />
            )}
          </>
        );
      }
      case "receipt":
        return (
          <>
            <View style={styles.stamp}>
              <Icon name="check" size={38} color={p.green} />
            </View>
            <Title
              over={"DOSSIER M-" + m.id}
              title="Terminée localement"
              sub="Les contrôles et les preuves sont enregistrés sur cet appareil."
            />
            <Info
              icon="upload"
              text="Le dossier reste en attente d’envoi. La simulation de réception le fera passer en validation."
            />
            <Button label="Ouvrir les envois" action={() => root("queue")} />
            <Button
              secondary
              label="Retour aux missions"
              action={() => root("missions")}
            />
          </>
        );
      case "reports": {
        const items = missions.filter(
          (item) =>
            item.stage !== "Affectée" &&
            (reportFilter === "Tous" || item.stage === reportFilter) &&
            [item.code, item.title, item.zone, "M-" + item.id].some((value) =>
              value
                .toLocaleLowerCase("fr")
                .includes(search.trim().toLocaleLowerCase("fr")),
            ),
        );
        return (
          <>
            <Title
              over="CARNET D’INSPECTION"
              title="Mes dossiers"
              sub="Retrouvez les inspections et les retours du superviseur."
            />
            <TextInput
              accessibilityLabel="Rechercher un dossier"
              placeholder="Rechercher un dossier, un équipement…"
              placeholderTextColor={p.quiet}
              value={search}
              onChangeText={setSearch}
              style={[s.body, styles.search]}
            />
            <View style={styles.wrap}>
              {[
                "Tous",
                "En cours",
                "Terminée localement",
                "En validation",
                "À corriger",
                "Approuvée",
              ].map((a) => (
                <Option
                  key={a}
                  label={a}
                  selected={a === reportFilter}
                  action={() => setReportFilter(a)}
                />
              ))}
            </View>
            <View style={s.section}>
              {items.map((item) => (
                <View key={item.id} style={[s.card, s.inner]}>
                  <View style={s.between}>
                    <Micro>DOSSIER M-{item.id}</Micro>
                    <Chip label={item.stage} />
                  </View>
                  <MissionRow m={item} action={() => openMission(item.id)} />
                </View>
              ))}
              {!items.length && <Info text="Aucun dossier pour ce filtre." />}
            </View>
          </>
        );
      }
      case "queue":
        return (
          <Outbox
            missions={missions}
            online={online}
            setOnline={connection}
            update={update}
            open={openMission}
            conflict={(id) => go("conflict", id)}
            synchronize={synchronize}
            storageIssue={storageIssue}
          />
        );
      case "conflict":
        return (
          <>
            <Title
              over={"RÉVISION  /  M-" + m.id}
              title="Conflit de versions"
              sub="Une modification distante a été simulée pour cet équipement."
            />
            <View style={[s.card, s.inner]}>
              <Field label="Copie locale" value={"Révision " + m.revision} />
              <Field
                label="Copie distante"
                value={"Révision " + (m.revision + 1)}
              />
              <Text style={s.sub}>
                Le commentaire du superviseur a changé. Les observations et
                photos terrain sont conservées.
              </Text>
            </View>
            <Button
              label="Conserver mon relevé et réessayer"
              icon="sync"
              action={() => {
                void update(m.id, (old) =>
                  old.transfer === "En conflit"
                    ? {
                        ...old,
                        revision: old.revision + 1,
                        submission: old.id + "-r" + (old.revision + 1),
                        transfer: "En attente",
                      }
                    : old,
                );
                root("queue");
              }}
            />
            <Button secondary label="Décider plus tard" action={back} />
          </>
        );
      case "profile":
        return (
          <>
            <Title
              over="PROFIL DE DÉMONSTRATION"
              title="Salma El Idrissi"
              sub="Inspectrice terrain"
            />
            <View style={[s.card, s.inner]}>
              <Field label="Site affecté" value={site} />
              <Field label="Langue" value="Français" />
              <Field label="Session" value="Données d’exemple" />
            </View>
            <Info text="Vos photos, positions GPS et observations sont conservées sur cet appareil. Les missions et les retours du superviseur proviennent du jeu de démonstration." />
            <Button
              secondary
              label="Revoir l’accueil"
              action={() => go("welcome")}
            />
            <Button
              secondary
              label="Réinitialiser la démo"
              icon="sync"
              action={() => go("reset")}
            />
          </>
        );
      case "welcome":
        return (
          <>
            <Title
              over="INFRAGUARD TERRAIN"
              title="Votre carnet d’inspection"
              sub="Ouvrez la session de démonstration de Salma El Idrissi pour parcourir ses missions."
            />
            <View style={s.card}>
              <Plate m={missions[0]} />
            </View>
            <Button
              label="Entrer dans la démo"
              action={() => root("missions")}
            />
          </>
        );
      case "reset":
        return (
          <>
            <Title
              over="DONNÉES D’EXEMPLE"
              title="Recommencer la visite ?"
              sub="Les observations, les photos ajoutées et les positions GPS seront effacées de ce carnet. Les missions d’exemple seront restaurées."
            />
            <Button
              label="Recommencer la démo"
              action={() => {
                void change(initialMissions);
                setSearch("");
                setOnline(false);
                setReportFilter("Tous");
                root("missions");
              }}
            />
            <Button secondary label="Garder mes saisies" action={back} />
          </>
        );
    }
  }
  return (
    <View style={styles.desk}>
      <SafeAreaView style={styles.page}>
        <StatusBar style="dark" />
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
        >
          <View style={styles.header}>
            {isRoot ? (
              <View style={s.row}>
                <Brand />
                <View>
                  <Text style={styles.wordmark}>InfraGuard</Text>
                  <Micro color={p.rust}>TERRAIN</Micro>
                </View>
              </View>
            ) : (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Retour"
                style={[s.row, s.hit]}
                onPress={back}
              >
                <Icon name="back" />
                <Text style={s.bold}>Retour</Text>
              </Pressable>
            )}
            <View style={s.row}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Envois du carnet local"
                onPress={() => root("queue")}
                style={[s.row, s.hit, { gap: 4 }]}
              >
                <Icon name="book" size={14} color={p.quiet} />
                <Text style={{ fontSize: 11, color: p.quiet }}>
                  Carnet local
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Profil de Salma"
                onPress={() => go("profile")}
                style={styles.avatar}
              >
                <Text style={[s.mono, { color: p.ink, fontSize: 12 }]}>SE</Text>
              </Pressable>
            </View>
          </View>
          <ScrollView
            ref={scroll}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.content}
          >
            {storageIssue && (
              <View style={s.section}>
                <Info
                  icon="alert"
                  text={
                    ready
                      ? "Écriture locale impossible. Gardez le carnet ouvert et réessayez pour conserver vos modifications."
                      : "Le carnet enregistré ne peut pas être ouvert."
                  }
                />
                <Button
                  secondary
                  label="Réessayer le stockage"
                  action={retry}
                />
              </View>
            )}
            {ready
              ? sectionContent()
              : !storageIssue && (
                  <Text style={s.sub}>Chargement du carnet…</Text>
                )}
          </ScrollView>
          <View style={styles.nav}>
            {tabs.map((t) => {
              const active = stack[0].screen === t.screen;
              return (
                <Pressable
                  key={t.screen}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                  onPress={() => root(t.screen)}
                  style={styles.navItem}
                >
                  <View
                    style={[
                      styles.navIcon,
                      { backgroundColor: active ? p.peach : "transparent" },
                    ]}
                  >
                    <Icon
                      name={t.icon}
                      color={active ? p.rust : p.quiet}
                      size={21}
                    />
                  </View>
                  <Text
                    style={{
                      fontSize: 11,
                      fontWeight: active ? "700" : "500",
                      color: active ? p.rust : p.quiet,
                    }}
                  >
                    {t.title}
                    {t.screen === "queue" && queued.length
                      ? " (" + queued.length + ")"
                      : ""}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}
const styles = StyleSheet.create({
  desk: { flex: 1, alignItems: "center", backgroundColor: "#e8e8df" },
  page: { flex: 1, width: "100%", maxWidth: 488, backgroundColor: p.paper },
  header: {
    paddingHorizontal: 19,
    minHeight: 64,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderBottomWidth: 1,
    borderColor: p.line,
    backgroundColor: p.white,
  },
  wordmark: {
    fontFamily: "BarlowBold",
    fontSize: 24,
    lineHeight: 26,
    color: p.ink,
  },
  avatar: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 24,
    backgroundColor: "#ede8d7",
    borderWidth: 1,
    borderColor: p.line,
  },
  content: { padding: 20, paddingBottom: 32, gap: 22 },
  search: {
    minHeight: 46,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderRadius: 7,
    borderColor: p.line,
    backgroundColor: p.white,
  },
  ruled: { borderBottomWidth: 1, borderColor: p.line },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: 7 },
  input: {
    backgroundColor: p.white,
    padding: 13,
    borderWidth: 1,
    borderColor: p.line,
    borderRadius: 8,
    minHeight: 100,
    textAlignVertical: "top",
  },
  stamp: {
    width: 70,
    height: 70,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: p.mint,
    borderRadius: 35,
  },
  nav: {
    flexDirection: "row",
    borderTopWidth: 1,
    borderColor: p.line,
    backgroundColor: p.white,
  },
  navItem: {
    flex: 1,
    minHeight: 64,
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
  },
  navIcon: {
    width: 43,
    height: 28,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 8,
  },
});
