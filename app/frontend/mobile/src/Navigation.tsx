import React, { useEffect, useLayoutEffect, useState } from "react";
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import {
  GlassView,
  isGlassEffectAPIAvailable,
  isLiquidGlassAvailable,
} from "expo-glass-effect";
import { Icon } from "./Art";
import { p } from "./ui";

export const tabs = [
  { screen: "missions", label: "Missions", icon: "book" },
  { screen: "reports", label: "Dossiers", icon: "files" },
  { screen: "queue", label: "Envois", icon: "sync" },
] as const;
export type Tab = (typeof tabs)[number]["screen"];
export type Direction = "forward" | "back" | "tab";

const native = Platform.OS !== "web";
const glassAvailable =
  Platform.OS === "ios" && isGlassEffectAPIAvailable() && isLiquidGlassAvailable();

export function useReducedMotion() {
  const [reduced, setReduced] = useState(true);

  useEffect(() => {
    if (Platform.OS === "web") {
      const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
      const update = () => setReduced(preference.matches);
      update();
      preference.addEventListener("change", update);
      return () => preference.removeEventListener("change", update);
    }
    let subscribed = true;
    const subscription = AccessibilityInfo.addEventListener(
      "reduceMotionChanged",
      (value) => {
        subscribed = false;
        setReduced(value);
      },
    );
    void AccessibilityInfo.isReduceMotionEnabled().then(
      (value) => {
        if (subscribed) setReduced(value);
      },
      () => {},
    );
    return () => {
      subscribed = false;
      subscription.remove();
    };
  }, []);

  return reduced;
}

export function ScreenTransition({
  children,
  direction,
  reduced,
}: React.PropsWithChildren<{ direction?: Direction; reduced: boolean }>) {
  const [progress] = useState(() => new Animated.Value(1));

  useLayoutEffect(() => {
    if (reduced || !direction) {
      progress.setValue(1);
      return;
    }
    progress.setValue(0);
    const animation = Animated.timing(progress, {
      toValue: 1,
      duration: direction === "tab" ? 175 : 240,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: native,
      isInteraction: false,
    });
    animation.start();
    return () => animation.stop();
  }, [direction, progress, reduced]);

  const offset = direction === "forward" ? 24 : direction === "back" ? -18 : 0;
  return (
    <Animated.View
      style={[
        styles.screen,
        !reduced && direction && {
          opacity: progress.interpolate({ inputRange: [0, 1], outputRange: [0.45, 1] }),
          transform: [{ translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [offset, 0] }) }],
        },
      ]}
    >
      {children}
    </Animated.View>
  );
}

export function TabBar({
  active,
  pending,
  reduced,
  onSelect,
}: {
  active: Tab;
  pending: number;
  reduced: boolean;
  onSelect: (tab: Tab) => void;
}) {
  const activeIndex = tabs.findIndex((tab) => tab.screen === active);
  const [position] = useState(() => new Animated.Value(activeIndex));
  const [width, setWidth] = useState(0);
  const [useGlass, setUseGlass] = useState(false);
  const tabWidth = width / tabs.length;

  useEffect(() => {
    if (!glassAvailable) return;
    let subscribed = true;
    const subscription = AccessibilityInfo.addEventListener(
      "reduceTransparencyChanged",
      (value) => {
        subscribed = false;
        setUseGlass(!value);
      },
    );
    void AccessibilityInfo.isReduceTransparencyEnabled().then(
      (value) => {
        if (subscribed) setUseGlass(!value);
      },
      () => {},
    );
    return () => {
      subscribed = false;
      subscription.remove();
    };
  }, []);

  useLayoutEffect(() => {
    if (reduced) {
      position.setValue(activeIndex);
      return;
    }
    const animation = Animated.spring(position, {
      toValue: activeIndex,
      stiffness: 370,
      damping: 32,
      mass: 0.8,
      overshootClamping: true,
      useNativeDriver: native,
      isInteraction: false,
    });
    animation.start();
    return () => animation.stop();
  }, [activeIndex, position, reduced]);

  return (
    <View pointerEvents="box-none" style={styles.dock}>
      {useGlass && (
        <GlassView colorScheme="light" pointerEvents="none" style={styles.glass} />
      )}
      <View
        accessibilityRole="tablist"
        onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
        style={[styles.tabs, !useGlass && styles.solid]}
      >
        {tabWidth > 0 && (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.indicator,
              {
                width: tabWidth - 8,
                transform: [{ translateX: Animated.multiply(position, tabWidth) }],
              },
            ]}
          />
        )}
        {tabs.map((tab) => {
          const selected = active === tab.screen;
          const count = tab.screen === "queue" ? pending : 0;
          const color = selected ? p.blue : p.quiet;
          return (
            <Pressable
              key={tab.screen}
              accessibilityRole="tab"
              aria-selected={selected}
              accessibilityLabel={count ? `${tab.label}, ${count} ${count === 1 ? "dossier à envoyer" : "dossiers à envoyer"}` : tab.label}
              onPress={() => onSelect(tab.screen)}
              style={({ pressed }) => [
                styles.tab,
                pressed && { opacity: 0.65 },
              ]}
            >
              <View>
                <Icon name={tab.icon} color={color} size={22} />
                {count > 0 && (
                  <View style={styles.badge}>
                    <Text style={styles.badgeText}>{count > 99 ? "99+" : count}</Text>
                  </View>
                )}
              </View>
              <Text style={[styles.label, { color }]}>{tab.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  dock: {
    marginVertical: 8,
    marginHorizontal: 18,
    borderRadius: 34,
    boxShadow: "0px 6px 22px rgba(20, 38, 67, 0.14)",
  },
  glass: { ...StyleSheet.absoluteFill, borderRadius: 34 },
  tabs: {
    flexDirection: "row",
    borderRadius: 34,
    minHeight: 66,
  },
  solid: {
    backgroundColor: "rgba(255,255,255,0.97)",
    borderColor: p.line,
    borderWidth: StyleSheet.hairlineWidth,
  },
  indicator: {
    position: "absolute",
    top: 5,
    bottom: 5,
    left: 4,
    borderRadius: 29,
    backgroundColor: p.tint,
  },
  tab: {
    flex: 1,
    minHeight: 66,
    minWidth: 0,
    borderRadius: 30,
    alignItems: "center",
    justifyContent: "center",
    gap: 3,
    paddingVertical: 8,
  },
  label: { fontSize: 12, fontWeight: "600", textAlign: "center" },
  badge: {
    position: "absolute",
    top: -4,
    left: 15,
    minWidth: 16,
    borderRadius: 10,
    paddingHorizontal: 3,
    backgroundColor: p.rust,
  },
  badgeText: { color: p.white, fontSize: 10, lineHeight: 16, textAlign: "center", fontWeight: "700" },
});
