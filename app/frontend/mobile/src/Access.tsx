import React, { useEffect, useRef, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { randomUUID } from "expo-crypto";
import { sessionKey } from "./portalSync";
import { unlinkPortal } from "./portalStore";
import { endFieldSession } from "./fieldStore";
import {
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Bridge } from "./Bridge";
import { Icon } from "./Art";
import { ScreenTransition, useReducedMotion } from "./Navigation";
import { Button, Info, Title, p, s } from "./ui";
import { FieldTransferNote, type FieldNotice } from "./SyncStatus";

export type LocalProfile = { email: string; name?: string; sessionId?: string };
const emailPattern = /^[^\s@]+@[^\s@]+$/;

export function useLocalSession() {
  const [profile, setProfile] = useState<LocalProfile | null>();
  const [issue, setIssue] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    let active = true;
    async function restore() {
      try {
        const raw = await AsyncStorage.getItem(sessionKey);
        const parsed: unknown = raw ? JSON.parse(raw) : null;
        if (
          parsed && typeof parsed === "object" && "email" in parsed &&
          typeof parsed.email === "string" && emailPattern.test(parsed.email)
        ) {
          const name = "name" in parsed && typeof parsed.name === "string" ? parsed.name : undefined;
          const savedId = "sessionId" in parsed && typeof parsed.sessionId === "string" ? parsed.sessionId : undefined;
          const sessionId = savedId ?? (Platform.OS !== "web" ? randomUUID() : undefined);
          const restored = { email: parsed.email, name, sessionId };
          if (sessionId && !savedId) await AsyncStorage.setItem(sessionKey, JSON.stringify(restored));
          if (active) setProfile(restored);
          return;
        }
      } catch {
        if (active) setIssue("La session locale ne peut pas être restaurée.");
      }
      if (active) setProfile(null);
    }
    void restore();
    return () => { active = false; };
  }, []);

  async function update(next: LocalProfile | null) {
    if (saving) return;
    setSaving(true);
    setIssue("");
    try {
      if (next) {
        if (Platform.OS !== "web") next = {...next, sessionId: randomUUID()};
        await AsyncStorage.setItem(sessionKey, JSON.stringify(next));
      } else {
        if (Platform.OS !== "web") {
          await endFieldSession();
          if (profile?.sessionId) await unlinkPortal(profile.sessionId);
        }
        await AsyncStorage.removeItem(sessionKey);
      }
      setProfile(next);
    } catch {
      setIssue("Impossible d’enregistrer la session sur cet appareil. Réessayez.");
    } finally {
      setSaving(false);
    }
  }
  return { profile, issue, saving, update };
}

export function Access({
  connectField,
  fieldNotice,
  enter,
  issue,
  saving,
}: {
  connectField?: () => void;
  fieldNotice?: FieldNotice;
  enter: (value: LocalProfile) => void;
  issue: string;
  saving: boolean;
}) {
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [invalid, setInvalid] = useState<"name" | "email">();
  const [focused, setFocused] = useState<"name" | "email">();
  const nameInput = useRef<React.ComponentRef<typeof TextInput>>(null);
  const emailInput = useRef<React.ComponentRef<typeof TextInput>>(null);
  const reduced = useReducedMotion();
  const signup = mode === "signup";
  function submit() {
    if (saving) return;
    const address = email.trim().toLowerCase();
    const displayName = name.trim();
    if (signup && !displayName) {
      setInvalid("name");
      nameInput.current?.focus();
      return;
    }
    if (!emailPattern.test(address)) {
      setInvalid("email");
      emailInput.current?.focus();
      return;
    }
    setInvalid(undefined);
    enter({ email: address, name: signup ? displayName : undefined });
  }
  function switchMode() {
    setInvalid(undefined);
    setFocused(undefined);
    setMode(signup ? "signin" : "signup");
  }

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode={Platform.OS === "ios" ? "interactive" : "on-drag"}
        contentContainerStyle={styles.content}
      >
        <View style={styles.brand}>
          <View style={styles.brandRow}>
          <Image source={require("../assets/icon.png")} style={styles.logo} accessible={false} />
          <View style={[s.grow, styles.brandText]}>
            <Text style={styles.wordmark}>InfraGuard</Text>
            <Text style={styles.descriptor}>Carnet d’inspection terrain</Text>
          </View>
          </View>
          <View pointerEvents="none" style={styles.landscape}><Bridge night/></View>
        </View>
        <FieldTransferNote notice={fieldNotice}/>
        {connectField && <Button icon="book" label="Mes tournées" action={connectField}/>}
        <ScreenTransition key={mode} direction={signup ? "forward" : "back"} reduced={reduced}>
          <View style={[s.card, styles.form]}>
            <Title
              title={signup ? "Inscription" : connectField ? "Carnet local" : "Connexion"}
              sub={signup ? "Créez votre profil pour ouvrir le carnet." : "Saisissez votre e-mail pour ouvrir le carnet."}
            />
            {signup && (
              <View style={styles.field}>
                <Text style={styles.label}>Nom complet</Text>
                <View style={[styles.input, focused === "name" && styles.focus, invalid === "name" && styles.invalid]}>
                  <Icon name="person" size={19} color={p.quiet} />
                  <TextInput
                    ref={nameInput}
                    accessibilityLabel="Nom complet"
                    aria-invalid={invalid === "name"}
                    autoComplete="name"
                    autoCapitalize="words"
                    value={name}
                    onChangeText={(value) => { setName(value); if (invalid === "name") setInvalid(undefined); }}
                    onFocus={() => setFocused("name")}
                    onBlur={() => setFocused(undefined)}
                    placeholder="Votre nom"
                    placeholderTextColor={p.quiet}
                    maxLength={100}
                    onSubmitEditing={() => emailInput.current?.focus()}
                    returnKeyType="next"
                    submitBehavior="submit"
                    style={[s.body, styles.editor]}
                  />
                </View>
                {invalid === "name" && <Text aria-live="polite" style={styles.error}>Saisissez votre nom.</Text>}
              </View>
            )}
            <View style={styles.field}>
              <Text style={styles.label}>Adresse e-mail</Text>
              <View style={[styles.input, focused === "email" && styles.focus, invalid === "email" && styles.invalid]}>
                <Icon name="mail" size={19} color={p.quiet} />
                <TextInput
                  ref={emailInput}
                  accessibilityLabel="Adresse e-mail"
                  aria-invalid={invalid === "email"}
                  autoComplete="email"
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoCorrect={false}
                  value={email}
                  maxLength={254}
                  onChangeText={(value) => { setEmail(value); if (invalid === "email") setInvalid(undefined); }}
                  onFocus={() => setFocused("email")}
                  onBlur={() => setFocused(undefined)}
                  placeholder="nom@exemple.com"
                  placeholderTextColor={p.quiet}
                  onSubmitEditing={submit}
                  returnKeyType="go"
                  style={[s.body, styles.editor]}
                />
              </View>
              {invalid === "email" && <Text aria-live="polite" style={styles.error}>Saisissez une adresse e-mail valide.</Text>}
            </View>
            {!!issue && <Info text={issue} icon="alert" />}
            <Button
              label={saving ? "Ouverture du carnet…" : signup ? "Créer mon profil" : "Se connecter"}
              action={submit}
              disabled={saving}
            />
            <View style={styles.switchRow}>
              <Text style={s.sub}>{signup ? "Déjà un profil ?" : "Première utilisation ?"}</Text>
              <Pressable accessibilityRole="button" disabled={saving} onPress={switchMode}
                style={({ pressed }) => [styles.switchButton, (pressed || saving) && { opacity: 0.6 }]}>
                <Text style={styles.switchText}>{signup ? "Revenir à la connexion" : "Créer un profil"}</Text>
              </Pressable>
            </View>
          </View>
        </ScreenTransition>
        <View style={styles.local}>
          <View style={styles.localIcon}><Icon name="book" size={17} color={p.blue} /></View>
          <View style={[s.grow, { gap: 2 }]}>
            <Text style={styles.label}>Mode local</Text>
            <Text style={s.sub}>Accès sans mot de passe. Les dossiers sont partagés sur cet appareil.</Text>
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: 18, paddingTop: 20, paddingBottom: 30, gap: 17 },
  brand: { borderRadius: 20, overflow: "hidden", backgroundColor: p.navy },
  brandRow: {flexDirection: "row", alignItems: "center", gap: 13, padding: 18, paddingBottom: 10},
  landscape: {width:"100%", aspectRatio: 360/119},
  logo: { width: 56, height: 56, borderRadius: 15, backgroundColor: "#f9f7ef" },
  brandText: { gap: 4 },
  wordmark: { color: p.white, fontSize: 27, fontWeight: "800", letterSpacing: -0.8 },
  descriptor: { color: "#d7e4ef", fontSize: 13, lineHeight: 18 },
  form: { padding: 18, gap: 16 },
  field: { gap: 7 },
  label: { color: p.ink, fontSize: 14, fontWeight: "700" },
  input: {
    minHeight: 52, flexDirection: "row", alignItems: "center", gap: 10,
    paddingLeft: 13, borderRadius: 13, borderWidth: 1, borderColor: p.line,
    backgroundColor: p.paper,
  },
  editor: { flex: 1, minWidth: 0, minHeight: 50, paddingVertical: 10, paddingRight: 12 },
  focus: { borderColor: p.blue },
  invalid: { borderColor: p.rust },
  error: { color: p.rust, fontSize: 13, lineHeight: 18 },
  switchRow: {
    flexDirection: "row", alignItems: "center", justifyContent: "center", flexWrap: "wrap",
    columnGap: 8, paddingTop: 3, borderTopWidth: StyleSheet.hairlineWidth, borderColor: p.line,
  },
  switchButton: { minHeight: 44, justifyContent: "center" },
  switchText: { color: p.blue, fontSize: 14, fontWeight: "700" },
  local: { flexDirection: "row", alignItems: "center", gap: 11, paddingHorizontal: 7 },
  localIcon: {
    width: 37, height: 37, borderRadius: 12, backgroundColor: p.tint,
    alignItems: "center", justifyContent: "center",
  },
});
