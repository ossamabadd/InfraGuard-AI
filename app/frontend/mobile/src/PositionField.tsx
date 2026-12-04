import React, { useEffect, useRef, useState } from "react";
import { Platform, Text, View } from "react-native";
import * as Location from "expo-location";
import type { Position } from "./model";
import { Button, Info, Section, s } from "./ui";

const coord = (value: number) =>
  value.toLocaleString("fr-FR", {
    minimumFractionDigits: 5,
    maximumFractionDigits: 5,
  });
export function positionLabel(p: Position) {
  const accuracy =
    p.accuracy == null
      ? "précision indisponible"
      : "± " + Math.round(p.accuracy) + " m";
  return [
    p.sample ? "GPS d’exemple" : "GPS",
    coord(p.latitude) + "°, " + coord(p.longitude) + "°",
    accuracy,
  ].join(" · ");
}
async function locate(): Promise<Position> {
  if (Platform.OS === "web") {
    const result = await new Promise<GeolocationPosition>((resolve, reject) =>
      navigator.geolocation.getCurrentPosition(resolve, reject, {
        enableHighAccuracy: true,
        maximumAge: 0,
        timeout: 20000,
      }),
    );
    return {
      latitude: result.coords.latitude,
      longitude: result.coords.longitude,
      accuracy: result.coords.accuracy,
      timestamp: result.timestamp,
    };
  }
  if (!(await Location.requestForegroundPermissionsAsync()).granted)
    throw { code: 1 };
  const { coords, timestamp } = await Location.getCurrentPositionAsync({
    accuracy: Location.Accuracy.High,
  });
  return {
    latitude: coords.latitude,
    longitude: coords.longitude,
    accuracy: coords.accuracy,
    timestamp,
  };
}
export function PositionField({
  value,
  save,
}: {
  value?: Position;
  save: (position?: Position) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState("");
  const request = useRef(0);
  useEffect(
    () => () => {
      request.current++;
    },
    [],
  );
  async function capture() {
    const id = ++request.current;
    setBusy(true);
    setIssue("");
    const timeout = setTimeout(() => {
      if (id === request.current) {
        request.current++;
        setBusy(false);
        setIssue(
          "Aucune position reçue. Réessayez à ciel ouvert ou continuez sans GPS.",
        );
      }
    }, 25000);
    try {
      const point = await locate();
      if (id === request.current) save(point);
    } catch (error) {
      if (id === request.current)
        setIssue(
          (error as { code?: number })?.code === 1
            ? "Accès à la position refusé. Vous pouvez l’autoriser dans les réglages ou continuer sans GPS."
            : "Position indisponible. Réessayez à ciel ouvert ou continuez sans GPS.",
        );
    } finally {
      clearTimeout(timeout);
      if (id === request.current) setBusy(false);
    }
  }
  return (
    <View style={s.section}>
      <Section title="Position GPS" meta="FACULTATIVE" />
      {value && <Text style={s.body}>{positionLabel(value)}</Text>}
      {!!issue && <Info text={issue} icon="target" />}
      <Button
        secondary
        icon="target"
        disabled={busy}
        label={
          busy
            ? "Recherche de la position…"
            : value
              ? "Actualiser la position"
              : "Relever ma position"
        }
        action={() => void capture()}
      />
      {value && (
        <Button
          secondary
          icon="remove"
          label="Retirer la position"
          disabled={busy}
          action={() => save()}
        />
      )}
    </View>
  );
}
