import React from "react";
import { Text, View } from "react-native";
import type { Mission } from "./model";
import {
  Button,
  Chip,
  Entry,
  Field,
  Info,
  Micro,
  Option,
  Section,
  Title,
  s,
} from "./ui";

type Props = {
  missions: Mission[];
  online: boolean;
  setOnline: (value: boolean) => void;
  update: (id: string, edit: (m: Mission) => Mission) => Promise<boolean>;
  open: (id: string) => void;
  conflict: (id: string) => void;
  synchronize: () => void;
  storageIssue: boolean;
};
export function Outbox({
  missions,
  online,
  setOnline,
  update,
  open,
  conflict,
  synchronize,
  storageIssue,
}: Props) {
  const queued = missions.filter((m) => m.stage === "Terminée localement");
  const active = queued.some((m) => m.transfer === "En transfert");
  const eligible = queued.some(
    (m) => m.transfer === "En attente" || m.transfer === "En échec",
  );
  return (
    <>
      <Title
        over="SYNCHRONISATION"
        title="Envois"
        sub="Les dossiers terminés restent sur cet appareil jusqu’à confirmation de réception."
      />
      <View style={[s.card, s.inner]}>
        <Section title="Serveur de démonstration" />
        <Text style={s.sub}>
          Testez une réception ou une coupure. Les photos et les relevés restent
          sur cet appareil.
        </Text>
        <View style={[s.row, { flexWrap: "wrap" }]}>
          <Option
            label="Hors ligne"
            selected={!online}
            action={() => setOnline(false)}
          />
          <Option
            label="En ligne"
            selected={online}
            action={() => setOnline(true)}
          />
        </View>
      </View>
      <Section
        title="File d’envoi"
        meta={String(queued.length).padStart(2, "0")}
      />
      {!queued.length && (
        <Info
          icon="check"
          text="Aucun dossier en attente. Les prochaines inspections terminées apparaîtront ici."
        />
      )}
      {queued.map((item) => {
        const photos = item.controls.flatMap((c) => c.photos);
        return (
          <View key={item.id} style={[s.card, s.inner]}>
            <View style={s.between}>
              <Micro>DOSSIER M-{item.id}</Micro>
              <Chip label={item.transfer} />
            </View>
            <Entry
              title={item.title}
              sub={item.stage}
              icon="files"
              action={() => open(item.id)}
            />
            <Field
              label="Photos reçues (simulation)"
              value={
                photos.filter((p) => p.received).length + " / " + photos.length
              }
            />
            {item.transfer === "En échec" && (
              <Text style={s.sub}>
                Envoi interrompu. Les photos déjà reçues sont conservées.
              </Text>
            )}
            {item.transfer === "En conflit" ? (
              <Button
                secondary
                label="Examiner le conflit"
                icon="flag"
                action={() => conflict(item.id)}
              />
            ) : (
              <>
                {online && (
                  <Button
                    secondary
                    label="Simuler un conflit"
                    icon="flag"
                    action={() => {
                      void update(item.id, (m) => ({
                        ...m,
                        transfer: "En conflit",
                      }));
                      conflict(item.id);
                    }}
                  />
                )}
                {online && item.transfer === "En transfert" && (
                  <Button
                    secondary
                    label="Simuler une interruption"
                    icon="offline"
                    action={() => {
                      void update(item.id, (m) => ({
                        ...m,
                        transfer: "En échec",
                      }));
                    }}
                  />
                )}
              </>
            )}
          </View>
        );
      })}
      {!!queued.length && (
        <Button
          label={
            active
              ? "Transfert en cours…"
              : queued.some((m) => m.transfer === "En échec")
                ? "Reprendre le transfert"
                : "Simuler la réception"
          }
          disabled={!online || active || !eligible || storageIssue}
          icon="sync"
          action={synchronize}
        />
      )}
      <Section title="Dossiers reçus (démo)" />
      {missions
        .filter((m) => m.transfer === "Synchronisé")
        .map((item) => (
          <Entry
            key={item.id}
            title={item.title}
            sub={item.stage + " · M-" + item.id}
            icon="cloud"
            action={() => open(item.id)}
          />
        ))}
    </>
  );
}
