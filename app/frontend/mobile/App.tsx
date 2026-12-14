import React, { useEffect, useRef, useState } from "react";
import {
  BackHandler,
  Keyboard,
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
import { useNotebook } from "./src/useNotebook";
import { ConnectedField, canOpenConnectedField, LockedFieldSync } from "./src/ConnectedField";
import { Access, useLocalSession, type LocalProfile } from "./src/Access";
import { MissionOverview } from "./src/MissionOverview";
import { NewMission } from "./src/NewMission";
import {
  ScreenTransition,
  TabBar,
  tabs,
  useReducedMotion,
  type Direction,
  type Tab,
} from "./src/Navigation";
import { Outbox } from "./src/Outbox";
import { SyncStatus, transferLabel, type FieldNotice } from "./src/SyncStatus";
import { ExportDossierButton } from "./src/ExportDossierButton";
import { dossierExport } from "./src/dossierExport";
import { usePortalSync } from "./src/usePortalSync";
import { PositionField, positionLabel } from "./src/PositionField";
import { photoUri, releaseUri } from "./src/media";
import { Brand, Icon } from "./src/Art";
import {
  complete,
  count,
  editable,
  equipmentTypes,
  enqueue,
  fieldKit,
  type Answer,
  type Control,
  type Mission,
} from "./src/model";
import {
  Bar,
  Button,
  Chip,
  EmptyState,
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
  | Tab
  | "profile"
  | "new"
  | "detail"
  | "history"
  | "checklist"
  | "control"
  | "evidence"
  | "summary"
  | "receipt"
  | "prepare";
type Route = { screen: Screen; id?: string; index?: number };
export default function App() {
  return (
    <SafeAreaProvider>
      <SessionGate />
    </SafeAreaProvider>
  );
}
function SessionGate() {
  const session = useLocalSession();
  const [field, setField] = useState<"closed"|"shown"|"hidden">("closed");
  const [fieldNotice, setFieldNotice] = useState<FieldNotice>();
  const connectField = canOpenConnectedField ? () => setField("shown") : undefined;
  return <>
    {session.profile ? (
    <Notebook
      hidden={field==="shown"}
      profile={session.profile}
      signOut={() => { setField("closed"); void session.update(null); }}
      sessionIssue={session.issue}
      signingOut={session.saving}
      connectField={connectField}
      fieldNotice={fieldNotice}
    />
  ) : field!=="shown" && (
    <View style={styles.desk}>
      <SafeAreaView style={styles.page}>
        <StatusBar style="dark" />
        {session.profile === undefined ? (
          <Text style={[s.sub, { padding: 20 }]}>Ouverture de la session…</Text>
        ) : (
          <Access
            connectField={connectField}
            fieldNotice={fieldNotice}
            enter={(profile) => void session.update(profile)}
            issue={session.issue}
            saving={session.saving}
          />
        )}
      </SafeAreaView>
    </View>
  )}
  {field!=="closed" && <ConnectedField hidden={field==="hidden"} leave={()=>setField(session.profile?"hidden":"closed")} />}
  {field==="closed" && canOpenConnectedField && !session.saving && <LockedFieldSync notify={setFieldNotice}/>}
  </>;
}
function Notebook({
  hidden,
  profile,
  signOut,
  sessionIssue,
  signingOut,
  connectField,
  fieldNotice,
}: {
  hidden: boolean;
  profile: LocalProfile;
  signOut: () => void;
  sessionIssue: string;
  signingOut: boolean;
  connectField?: () => void;
  fieldNotice?: FieldNotice;
}) {
  const { missions, change, ready, storageIssue, retry } = useNotebook();
  const portal = usePortalSync(profile.sessionId, ready && !signingOut && !storageIssue, change);
  const [stack, setStack] = useState<[Route & { screen: Tab }, ...Route[]]>([
    { screen: "missions" },
  ]);
  const [direction, setDirection] = useState<Direction>();
  const [keyboardVisible, setKeyboardVisible] = useState(false);
  const reducedMotion = useReducedMotion();
  const [reportFilter, setReportFilter] = useState("Tous");
  const [search, setSearch] = useState("");
  const [submitIssue, setSubmitIssue] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const routeVersion = useRef(0);
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const current = stack[stack.length - 1];
  const { screen } = current;
  const mission = missions.find((item) => item.id === current.id);
  const displayName = profile.name ?? profile.email.split("@")[0];
  const initials = displayName.trim().split(/\s+/).slice(0, 2)
    .map((part) => Array.from(part)[0]).join("").toLocaleUpperCase("fr-FR");
  const pending = missions.filter(
    item => item.stage === "Terminée localement" && !item.portalReceipt && (item.destination || item.uploadIssue),
  );
  const isRoot = tabs.some((t) => t.screen === screen);
  useEffect(() => {
    if (Platform.OS === "web") return;
    const ios = Platform.OS === "ios";
    const show = Keyboard.addListener(ios ? "keyboardWillShow" : "keyboardDidShow", () => setKeyboardVisible(true));
    const hide = Keyboard.addListener(ios ? "keyboardWillHide" : "keyboardDidHide", () => setKeyboardVisible(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  useEffect(() => {
    routeVersion.current++;
    setSubmitIssue("");
    scroll.current?.scrollTo({ y: 0, animated: false });
  }, [screen, current.id, current.index]);
  useEffect(() => {
    if (hidden) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (stack.length <= 1) return false;
      back();
      return true;
    });
    return () => sub.remove();
  }, [stack.length, hidden]);
  function go(next: Screen, id = current.id, i?: number) {
    setDirection("forward");
    setStack((old) => [...old, { screen: next, id, index: i }]);
  }
  function root(next: Tab) {
    if (stack.length === 1 && screen === next) {
      scroll.current?.scrollTo({ y: 0, animated: !reducedMotion });
      return;
    }
    setDirection("tab");
    setStack([{ screen: next }]);
  }
  function back() {
    setDirection("back");
    setStack(([first, ...rest]) => [first, ...rest.slice(0, -1)]);
  }
  function update(id: string, edit: (old: Mission) => Mission) {
    return change((list) =>
      list.map((item) => (item.id === id ? edit(item) : item)),
    );
  }
  function editControl(
    m: Mission,
    index: number,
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
  function start(m: Mission) {
    if (m.stage === "Affectée" || m.stage === "À corriger")
      update(m.id, (old) => ({
        ...old,
        stage: "En cours",
        transfer: "À jour",
      }));
    go("checklist", m.id);
  }
  async function finish(m: Mission) {
    if (submitting || !editable(m)) return;
    const version = routeVersion.current;
    setSubmitting(true);
    setSubmitIssue("");
    try {
      for (const photo of m.controls.flatMap((control) => control.photos)) {
        if (photo.file) releaseUri(await photoUri(photo.file));
      }
      if (version !== routeVersion.current) return;
      const completed = enqueue(m);
      if (completed.stage !== "Terminée localement") return;
      let file: {id: string; content: string} | undefined;
      if (Platform.OS !== "web") {
        try { file = {id: m.id, content: (await dossierExport(completed)).content}; }
        catch (error) {
          if (version === routeVersion.current)
            setSubmitIssue(error instanceof Error ? error.message : "Préparation du fichier impossible.");
          return;
        }
      }
      if (version !== routeVersion.current) return;
      const saved = await change(rows => rows.map(item => item.id === m.id ? {...completed,
        destination: portal.target, destinationName: portal.siteName, dossierFile: !!file} : item), file);
      if (saved) portal.wake();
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
  const progress = (item: Mission) =>
    `${count(item)} / ${item.controls.length} contrôles`;
  function missionContent(m: Mission) {
    const index = current.index ?? 0;
    const c = m.controls[index];
    const history = m.kit?.history ?? [];
    if ((screen === "control" || screen === "evidence") && !c) return unavailable();
    if (screen === "history" && !history[index]) return unavailable();
    switch (screen) {
      case "detail":
        return (
          <>
            <Title
              over={equipmentTypes[m.kind].toLocaleUpperCase("fr") + " · " + m.code}
              title={m.title}
              sub={m.zone}
            />
            <View style={s.card}>
              <Plate m={m} />
              <View style={s.inner}>
                <View style={s.between}>
                  <Micro>{m.code}</Micro>
                  <Chip label={m.stage} />
                </View>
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
                    ? start(m)
                    : go("summary")
              }
            />
            <View>
              <Section
                title="Dernières inspections"
                meta={history.length ? String(history.length) : undefined}
              />
              {!m.prepared && (
                <Text style={s.sub}>Le kit hors ligne doit être préparé.</Text>
              )}
              {m.prepared && !history.length && <Text style={s.sub}>Aucune inspection précédente.</Text>}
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
                value={"Version " + (m.kit ?? fieldKit()).version}
              />
              <Field
                label="Inspections précédentes"
                value={String(history.length)}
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
                <Info text="Enregistrez la fiche équipement et la checklist sur cet appareil." />
                <Button
                  icon="book"
                  label="Enregistrer le kit hors ligne"
                  action={() => {
                    update(m.id, (old) => ({
                      ...old,
                      prepared: true,
                      kit: fieldKit(),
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
              <Field label="Modèle" value={"Inspection visuelle · v" + (m.kit ?? fieldKit()).version} />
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
              <View style={s.segment}>
                {(["Conforme", "Défaut", "Sans objet"] as Answer[]).map((a) => (
                  <Option
                    key={a}
                    label={a}
                    selected={c.answer === a}
                    segmented
                    action={() => editControl(m, index, { answer: a })}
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
                maxLength={3000}
                value={c.note}
                multiline
                onChangeText={(note) => editControl(m, index, { note })}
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
                <Text style={s.sub}>{c.photos.length === 1 ? "1 photo jointe" : c.photos.length + " photos jointes"}</Text>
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
                void editControl(m, index, { position });
              }}
            />
            {complete(c) && index + 1 < m.controls.length && (
              <Button label="Contrôle suivant" action={() => {
                setDirection("forward");
                setStack(([first,...rest]) => [first,...rest.slice(0,-1),{screen:"control",id:m.id,index:index+1}]);
              }} />
            )}
            <Button secondary={complete(c) && index + 1 < m.controls.length} label="Retour aux contrôles" icon="check" action={back} />
          </>
        );
      case "evidence":
        return editable(m) ? (
          <Evidence
            key={m.id + "-" + index}
            control={c}
            save={(patch) => editControl(m, index, patch)}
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
              over={m.code + " · " + m.zone}
              title="Revue de l’inspection"
              sub={m.title}
            />
            <View style={[s.card, s.inner]}>
              <Field label="État du dossier" value={m.stage} />
              <Field label="Stockage" value="Sur cet appareil" />
              {m.stage === "Terminée localement" && <Field label="Envoi" value={transferLabel(m, portal)} />}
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
                      : "Terminer sur cet appareil"
                  }
                  icon="check"
                  disabled={!done || submitting || storageIssue || portal.restoring || portal.busy}
                  action={() => void finish(m)}
                />
              </>
            ) : (
              <>
                {m.stage === "Terminée localement" && <ExportDossierButton mission={m} />}
                <Button
                  secondary
                  label="Voir les dossiers terminés"
                  icon="files"
                  action={() => root("queue")}
                />
              </>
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
              over={m.code + " · " + m.title}
              title="Terminée localement"
              sub="Les contrôles et les preuves sont enregistrés sur cet appareil."
            />
            <Chip label={transferLabel(m, portal)} />
            <Info
              icon={m.uploadIssue ? "alert" : "info"}
              text={m.portalReceipt ? "Le portail a confirmé la réception du dossier." : m.uploadIssue ??
                (portal.needsLogin ? "Reconnectez le compte du portail dans Envois." :
                m.destination ? "Envoi automatique vers " + (m.destinationName || "le portail") + " dès le retour du Wi-Fi ou des données mobiles." :
                "Ouvrez Envois pour consulter les options de transfert vers le portail.")}
            />
            <Button label="Voir les dossiers terminés" icon="files" action={() => root("queue")} />
            {!m.destination && <ExportDossierButton mission={m} />}
            <Button
              secondary
              label="Retour aux missions"
              action={() => root("missions")}
            />
          </>
        );
      default:
        return unavailable();
    }
  }
  function unavailable() {
    return <EmptyState icon="files" title="Dossier indisponible" text="Revenez aux missions ou aux dossiers." />;
  }
  function sectionContent() {
    switch (screen) {
      case "missions":
        return <MissionOverview missions={missions} open={openMission} create={() => go("new")}
          connectField={connectField} fieldNotice={fieldNotice} portal={portal} queue={()=>root("queue")} />;
      case "new":
        return (
          <NewMission
            save={(created) => {
              void change((list) => [...list, created]);
              setDirection("forward");
              setStack(([first]) => [first, { screen: "detail", id: created.id }]);
            }}
          />
        );
      case "reports": {
        const reports = missions.filter((item) => item.stage !== "Affectée");
        const items = reports.filter(
          (item) =>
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
              sub="Retrouvez vos relevés et les inspections terminées."
            />
            {!reports.length ? (
              <EmptyState icon="files" title="Aucun dossier" text="Les inspections commencées apparaîtront ici." />
            ) : (
              <>
                <View style={styles.search}>
                  <Icon name="search" color={p.quiet} size={18} />
                  <TextInput
                    accessibilityLabel="Rechercher un dossier"
                    placeholder="Rechercher un dossier…"
                    placeholderTextColor={p.quiet}
                    value={search}
                    onChangeText={setSearch}
                    returnKeyType="search"
                    style={[s.body, s.grow, styles.searchInput]}
                  />
                  {!!search && (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Effacer la recherche"
                      onPress={() => setSearch("")}
                      style={({ pressed }) => [styles.clearSearch, pressed && { opacity: 0.55 }]}
                    >
                      <Icon name="close" color={p.quiet} size={16} />
                    </Pressable>
                  )}
                </View>
                <View style={styles.wrap}>
                  {[
                    "Tous",
                    "En cours",
                    "Terminée localement",
                    "En validation",
                    "À corriger",
                    "Approuvée",
                  ].filter(a=>a==="Tous" || reports.some(m=>m.stage===a) || a===reportFilter).map((a) => (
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
            )}
          </>
        );
      }
      case "queue":
        return <Outbox missions={missions} open={openMission} portal={portal} />;
      case "profile":
        return (
          <>
            <Title title="Profil" />
            <View style={[s.card, s.inner]}>
              {profile.name && <Field label="Nom" value={profile.name} />}
              <Field label="E-mail" value={profile.email} />
              <Field label="Session" value="Accès local" />
            </View>
            <Info text="Le carnet et ses inspections sont conservés sur cet appareil." />
            <Entry title="Synchronisation" sub={portal.siteName || "Envois et liaison au portail"}
              icon="sync" action={()=>root("queue")} />
            {connectField && <Button secondary icon="book" label="Mode terrain connecté" action={connectField}/>}
            {!!sessionIssue && <Info icon="alert" text={sessionIssue} />}
            <Button secondary label="Se déconnecter" icon="back" action={signOut} disabled={signingOut} />
          </>
        );
      default:
        return mission ? missionContent(mission) : unavailable();
    }
  }
  return (
    <View style={[styles.desk, hidden && {display:"none"}]}>
      <SafeAreaView style={styles.page}>
        <StatusBar style="dark" />

        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
        >
          <View style={styles.header}>
            {isRoot ? (
              <View style={[s.row, s.grow]}>
                <Brand />
                <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.wordmark, s.grow]}>InfraGuard</Text>
              </View>
            ) : (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Retour"
                style={({ pressed }) => [s.row, s.hit, pressed && { opacity: 0.5 }]}
                onPress={back}
              >
                <Icon name="chevronBack" color={p.blue} size={21} />
                <Text style={styles.back}>Retour</Text>
              </Pressable>
            )}
            <View style={s.row}>
              <SyncStatus portal={portal} pending={pending} storageIssue={storageIssue} open={()=>root("queue")}/>
              <Pressable disabled={screen==="profile"}
                accessibilityRole="button"
                accessibilityLabel="Ouvrir le profil"
                onPress={() => go("profile")}
                style={({ pressed }) => [styles.avatar, pressed && { opacity: 0.6 }]}
              >
                <Text style={styles.avatarText}>{initials}</Text>
              </Pressable>
            </View>
          </View>
          <View style={styles.viewport}>
            <ScreenTransition
              key={`${stack.length}/${screen}/${current.id}/${current.index}`}
              direction={direction}
              reduced={reducedMotion}
            >
              <ScrollView
                ref={scroll}
                keyboardShouldPersistTaps="handled"
                keyboardDismissMode={Platform.OS === "ios" ? "interactive" : "on-drag"}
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
                    <Button secondary label="Réessayer le stockage" action={retry} />
                  </View>
                )}
                {ready
                  ? sectionContent()
                  : !storageIssue && <Text style={s.sub}>Chargement du carnet…</Text>}
              </ScrollView>
            </ScreenTransition>
          </View>
          {!keyboardVisible && (
            <TabBar
              active={stack[0].screen}
              pending={pending.length}
              reduced={reducedMotion}
              onSelect={root}
            />
          )}
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}
const styles = StyleSheet.create({
  desk: { flex: 1, alignItems: "center", backgroundColor: "#e0e9eb" },
  page: {
    flex: 1,
    width: "100%",
    maxWidth: 520,
    backgroundColor: p.paper,
    boxShadow: "0px 0px 52px rgba(24, 45, 78, 0.10)",
  },
  viewport: { flex: 1, overflow: "hidden" },
  header: {
    paddingHorizontal: 16,
    minHeight: 64,
    backgroundColor: p.white,
    borderBottomWidth: 1,
    borderColor: p.line,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 6,
  },
  wordmark: {
    fontSize: 18,
    fontWeight: "800",
    letterSpacing: -0.7,
    color: p.ink,
  },
  back: { fontSize: 17, color: p.blue, fontWeight: "600" },
  avatar: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 24,
    backgroundColor: p.tint,
  },
  avatarText: { color: p.blue, fontSize: 13, fontWeight: "700" },
  content: { padding: 18, paddingTop: 20, paddingBottom: 22, gap: 18 },
  search: {
    minHeight: 48,
    paddingLeft: 13,
    borderRadius: 15,
    backgroundColor: p.gray,
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
  },
  searchInput: { minHeight: 46, paddingRight: 10, fontSize: 16 },
  clearSearch: { minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center" },
  ruled: { borderBottomWidth: 1, borderColor: p.line },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: 7 },
  input: {
    backgroundColor: p.white,
    padding: 13,
    borderWidth: 1,
    borderColor: p.line,
    borderRadius: 16,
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
});
