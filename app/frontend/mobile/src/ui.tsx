import React from "react";
import {
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type TextStyle,
} from "react-native";
import { Drawing, Icon, type IconName } from "./Art";
import { type Mission } from "./model";

export const p = {
  ink: "#193247",
  quiet: "#52636c",
  paper: "#faf8f1",
  white: "#fffdf7",
  line: "#d7d7ca",
  orange: "#ff793d",
  rust: "#a44320",
  peach: "#fce9da",
  green: "#365f50",
  mint: "#e4eee4",
  grid: "#eeebdc",
  gray: "#eaece5",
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
    borderRadius: 13,
    overflow: "hidden",
  },
  inner: { padding: 16, gap: 12 },
  body: { color: p.ink, fontSize: 15, lineHeight: 22 },
  sub: { color: p.quiet, fontSize: 13, lineHeight: 19 },
  title: {
    fontFamily: "BarlowBold",
    fontSize: 44,
    lineHeight: 47,
    color: p.ink,
  },
  heading: {
    fontFamily: "BarlowSemi",
    fontSize: 26,
    lineHeight: 30,
    color: p.ink,
  },
  bold: { fontSize: 16, fontWeight: "700", color: p.ink },
  mono: {
    fontFamily: Platform.select({
      ios: "Menlo",
      android: "monospace",
      default: "monospace",
    }),
    fontSize: 10,
    letterSpacing: 1,
    fontWeight: "600",
    color: p.quiet,
  },
  hit: { minHeight: 44, justifyContent: "center" },
  line: { height: 1, backgroundColor: p.line },
  grow: { flex: 1, minWidth: 0 },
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
      {over && <Micro color={p.rust}>{over}</Micro>}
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
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={action}
      style={({ pressed }) => [
        {
          flexDirection: "row",
          justifyContent: "space-between",
          alignItems: "center",
          paddingHorizontal: 16,
          minHeight: 48,
          borderRadius: 7,
          backgroundColor: secondary ? p.white : p.orange,
          borderWidth: 1,
          borderColor: secondary ? p.line : p.orange,
          opacity: disabled ? 0.45 : pressed ? 0.75 : 1,
        },
      ]}
    >
      <Text style={[s.bold, { fontSize: 15, flexShrink: 1 }]}>{label}</Text>
      <Icon name={icon} size={18} />
    </Pressable>
  );
}
export function Chip({ label }: { label: string }) {
  const hot = [
    "En cours",
    "À corriger",
    "En attente",
    "En conflit",
    "Défaut",
  ].includes(label);
  const good = ["À jour", "Conforme", "Synchronisé", "Approuvée"].includes(
    label,
  );
  const color = hot ? p.rust : good ? p.green : p.quiet;
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 5,
        backgroundColor: hot ? p.peach : good ? p.mint : p.gray,
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 4,
        alignSelf: "flex-start",
      }}
    >
      <View
        style={{ width: 5, height: 5, borderRadius: 5, backgroundColor: color }}
      />
      <Text style={{ color, fontWeight: "600", fontSize: 11 }}>{label}</Text>
    </View>
  );
}
export function Bar({
  value,
  total,
  dark,
}: {
  value: number;
  total: number;
  dark?: boolean;
}) {
  return (
    <View style={{ flexDirection: "row", gap: 4 }}>
      {Array.from({ length: total }, (_, i) => (
        <View
          key={i}
          style={{
            flex: 1,
            height: 4,
            borderRadius: 2,
            backgroundColor: i < value ? p.orange : dark ? "#516674" : p.line,
          }}
        />
      ))}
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
        backgroundColor: p.grid,
        borderRadius: 8,
        padding: 13,
        alignItems: "flex-start",
      }}
    >
      <Icon name={icon} size={19} />
      <Text style={[s.sub, s.grow, { color: p.ink }]}>{text}</Text>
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
      <View style={{ width: 32 }}>
        <Icon name={icon} />
      </View>
      <View style={s.grow}>
        <Text style={s.bold}>{title}</Text>
        {sub && <Text style={s.sub}>{sub}</Text>}
      </View>
      {end && <Text style={s.sub}>{end}</Text>}
      <Icon name="next" size={17} />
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
        <Micro>{m.code} / VUE AXON.</Micro>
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
          borderRadius: 6,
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
      <Icon name="next" size={17} />
    </Pressable>
  );
}
export function Option({
  label,
  selected,
  action,
}: {
  label: string;
  selected: boolean;
  action: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={action}
      style={{
        borderRadius: 7,
        backgroundColor: selected ? p.ink : p.white,
        borderWidth: 1,
        borderColor: selected ? p.ink : p.line,
        paddingHorizontal: 12,
        minHeight: 44,
        justifyContent: "center",
      }}
    >
      <Text
        style={{
          color: selected ? p.white : p.ink,
          fontWeight: "600",
          fontSize: 13,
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
