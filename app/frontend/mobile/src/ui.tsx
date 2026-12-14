import React from "react";
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type TextStyle,
} from "react-native";
import { Drawing, Icon, type IconName } from "./Art";
import { type Mission } from "./model";

export const p = {
  ink: "#173346",
  quiet: "#506772",
  paper: "#f4f7f7",
  white: "#ffffff",
  line: "#d8e3e5",
  blue: "#0b6467",
  tint: "#e0f1ef",
  rust: "#9c3d16",
  peach: "#fff0e5",
  green: "#12684f",
  mint: "#ddf4e9",
  grid: "#e9f1f2",
  gray: "#e8eef0",
  orange: "#ff783c",
  navy: "#173b4d",
};
export const s = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 9 },
  between: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  section: { gap: 12 },
  card: {
    backgroundColor: p.white,
    borderColor: p.line,
    borderWidth: 1,
    borderRadius: 18,
    overflow: "hidden",
  },
  inner: { padding: 16, gap: 12 },
  body: { color: p.ink, fontSize: 16, lineHeight: 24 },
  sub: { color: p.quiet, fontSize: 14, lineHeight: 20 },
  title: {
    fontSize: 30,
    lineHeight: 36,
    letterSpacing: -0.9,
    fontWeight: "700",
    color: p.ink,
  },
  heading: {
    fontSize: 19,
    lineHeight: 24,
    letterSpacing: -0.45,
    fontWeight: "700",
    flexShrink: 1,
    color: p.ink,
  },
  bold: { fontSize: 16, fontWeight: "700", color: p.ink },
  mono: {
    flexShrink: 1,
    fontSize: 11,
    letterSpacing: 0.65,
    fontWeight: "700",
    color: p.quiet,
  },
  hit: { minHeight: 44, justifyContent: "center" },
  line: { height: 1, backgroundColor: p.line },
  grow: { flex: 1, minWidth: 0 },
  input: {
    minHeight: 48,
    paddingHorizontal: 13,
    paddingVertical: 9,
    borderWidth: 1,
    borderColor: p.line,
    borderRadius: 13,
    backgroundColor: p.white,
  },
  segment: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 4,
    backgroundColor: p.gray,
    borderRadius: 15,
    padding: 4,
  },
});
export function Micro({
  children,
  color,
}: React.PropsWithChildren<{ color?: string }>) {
  return <Text style={[s.mono, color ? { color } : null]}>{children}</Text>;
}
export function Title({
  over,
  title,
  sub,
}: {
  over?: string;
  title: string;
  sub?: string;
}) {
  return (
    <View style={{ gap: 5 }}>
      {over && <Micro color={p.blue}>{over}</Micro>}
      <Text accessibilityRole="header" style={s.title}>
        {title}
      </Text>
      {sub && <Text style={s.sub}>{sub}</Text>}
    </View>
  );
}
export function Section({ title, meta }: { title: string; meta?: string }) {
  return (
    <View style={s.between}>
      <Text accessibilityRole="header" style={s.heading}>
        {title}
      </Text>
      {meta && <Micro>{meta}</Micro>}
    </View>
  );
}
export function Button({
  label,
  action,
  icon = "arrow",
  secondary = false,
  disabled = false,
}: {
  label: string;
  action: () => void;
  icon?: IconName;
  secondary?: boolean;
  disabled?: boolean;
}) {
  const color = secondary ? p.blue : p.white;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={action}
      style={({ pressed }) => ({
        flexDirection: "row",
        justifyContent: "center",
        alignItems: "center",
        gap: 10,
        paddingHorizontal: 13,
        paddingVertical: 12,
        minHeight: 50,
        borderRadius: 13,
        backgroundColor: secondary ? p.tint : p.blue,
        opacity: disabled ? 0.52 : pressed ? 0.76 : 1,
      })}
    >
      <Text style={[s.bold, { color, flexShrink: 1, textAlign: "center" }]}>{label}</Text>
      <Icon name={icon} color={color} size={18} />
    </Pressable>
  );
}
export function Chip({ label }: { label: string }) {
  const hot = [
    "En échec",
    "À corriger",
    "En attente",
    "En conflit",
    "Défaut",
  ].includes(label);
  const good = ["À jour", "Conforme", "Synchronisé", "Approuvée", "Clôturée", "Sur cet appareil"].includes(
    label,
  );
  const active = ["En cours", "En transfert", "En validation", "En vérification"].includes(label);
  const color = hot ? p.rust : good ? p.green : active ? p.blue : p.quiet;
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 5,
        backgroundColor: hot ? p.peach : good ? p.mint : active ? p.tint : p.gray,
        paddingHorizontal: 9,
        paddingVertical: 5,
        borderRadius: 30,
        alignSelf: "flex-start",
        flexShrink: 1,
      }}
    >
      <View style={{ width: 6, height: 6, borderRadius: 5, backgroundColor: color }} />
      <Text style={{ color, fontWeight: "700", fontSize: 12, flexShrink: 1 }}>{label}</Text>
    </View>
  );
}
export function Bar({
  value,
  total,
  label = "Progression des contrôles",
}: {
  value: number;
  total: number;
  label?: string;
}) {
  const progress = total > 0 ? (value / total) * 100 : 0;
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      aria-valuemin={0}
      aria-valuenow={value}
      aria-valuemax={total}
      style={{ height: 6, borderRadius: 3, backgroundColor: p.gray, overflow: "hidden" }}
    >
      <View style={{ height: "100%", width: `${progress}%`, borderRadius: 3, backgroundColor: p.blue }} />
    </View>
  );
}
export function Info({
  text,
  icon = "info",
}: {
  text: string;
  icon?: IconName;
}) {
  return (
    <View
      style={{
        flexDirection: "row",
        gap: 10,
        backgroundColor: icon === "alert" ? p.peach : p.grid,
        borderRadius: 13,
        padding: 14,
        alignItems: "flex-start",
      }}
    >
      <Icon name={icon} size={19} color={icon === "alert" ? p.rust : p.blue} />
      <Text style={[s.sub, s.grow, { color: p.ink }]}>{text}</Text>
    </View>
  );
}
export function EmptyState({
  title,
  text,
  icon,
}: {
  title: string;
  text: string;
  icon: IconName;
}) {
  return (
    <View style={[s.card, s.inner, { paddingVertical: 27, alignItems: "center" }]}>
      <View style={{ width: 54, height: 54, borderRadius: 19, backgroundColor: p.tint, alignItems: "center", justifyContent: "center" }}>
        <Icon name={icon} size={26} color={p.blue} />
      </View>
      <Text accessibilityRole="header" style={[s.heading, { textAlign: "center" }]}>{title}</Text>
      <Text style={[s.sub, { textAlign: "center" }]}>{text}</Text>
    </View>
  );
}
export function Entry({
  title,
  sub,
  action,
  icon = "list",
  end,
}: {
  title: string;
  sub?: string;
  action: () => void;
  icon?: IconName;
  end?: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={action}
      style={({ pressed }) => [
        s.row,
        { paddingVertical: 14, opacity: pressed ? 0.65 : 1 },
      ]}
    >
      <View style={{ width: 36, height: 36, borderRadius: 11, alignItems: "center", justifyContent: "center", backgroundColor: icon === "check" ? p.mint : p.tint }}>
        <Icon name={icon} size={18} color={icon === "check" ? p.green : p.blue} />
      </View>
      <View style={s.grow}>
        <Text style={s.bold}>{title}</Text>
        {sub && <Text style={s.sub}>{sub}</Text>}
      </View>
      {end && <Text style={s.sub}>{end}</Text>}
      <Icon name="next" color={p.quiet} size={17} />
    </Pressable>
  );
}
export function Plate({ m }: { m: Mission }) {
  return (
    <View
      style={{
        backgroundColor: p.grid,
        paddingHorizontal: 12,
        paddingTop: 9,
        paddingBottom: 7,
        borderBottomWidth: 1,
        borderColor: p.line,
      }}
    >
      <View style={s.between}>
        <Micro>{m.code}</Micro>
      </View>
      <View style={{ height: 136 }}>
        <Drawing kind={m.kind} />
      </View>
    </View>
  );
}
export function MissionRow({ m, action }: { m: Mission; action: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={action}
      style={({ pressed }) => [
        s.row,
        { paddingVertical: 13, gap: 12, opacity: pressed ? 0.65 : 1 },
      ]}
    >
      <View
        style={{
          width: 62,
          height: 62,
          borderRadius: 13,
          backgroundColor: p.grid,
          overflow: "hidden",
          borderWidth: 1,
          borderColor: p.line,
        }}
      >
        <Drawing kind={m.kind} small />
      </View>
      <View style={[s.grow, { gap: 3 }]}>
        <Text style={[s.mono, { fontSize: 10 }]}>
          {m.time} / {m.code}
        </Text>
        <Text style={s.bold}>{m.title}</Text>
        <Text style={s.sub}>
          {m.zone}
          {!m.prepared ? " · À préparer" : ""}
        </Text>
      </View>
      <Icon name="next" color={p.quiet} size={17} />
    </Pressable>
  );
}
export function Option({
  label,
  selected,
  action,
  segmented = false,
}: {
  label: string;
  selected: boolean;
  action: () => void;
  segmented?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={action}
      style={({ pressed }) => [
        {
          borderRadius: 12,
          backgroundColor: selected ? (label === "Défaut" ? p.peach : segmented ? p.white : p.tint) : (segmented ? "transparent" : p.white),
          borderWidth: segmented ? 0 : 1,
          borderColor: selected ? p.blue : p.line,
          paddingHorizontal: 10,
          paddingVertical: 8,
          minHeight: 44,
          justifyContent: "center",
          opacity: pressed ? 0.65 : 1,
        },
        segmented && { flexBasis: 74, flexGrow: 1, flexShrink: 1 },
        segmented && selected && { boxShadow: "0px 1px 5px rgba(20, 38, 67, 0.15)" },
      ]}
    >
      <Text
        style={{
          color: selected ? (label === "Défaut" ? p.rust : p.blue) : p.ink,
          fontWeight: selected ? "700" : "600",
          fontSize: 14,
          textAlign: segmented ? "center" : "left",
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}
export function Field({ label, value }: { label: string; value: string }) {
  return (
    <View style={[s.between, { paddingVertical: 7 }]}>
      <Text style={s.sub}>{label}</Text>
      <Text
        style={[
          s.body,
          { textAlign: "right", flexShrink: 1, fontWeight: "600" } as TextStyle,
        ]}
      >
        {value}
      </Text>
    </View>
  );
}
