import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import * as Picker from "expo-image-picker";
import Svg, { Circle } from "react-native-svg";
import type { Control, Mark, Photo } from "./model";
import { discardPhoto, keepPhoto, photoUri, releaseUri } from "./media";
import { Icon } from "./Art";
import { Button, Info, Option, Section, Title, p, s } from "./ui";

export function PhotoView({
  photo,
  addMark,
}: {
  photo: Pick<Photo,"file"|"marks"> & Partial<Pick<Photo,"width"|"height">>;
  addMark?: (mark: Mark) => void;
}) {
  const [uri, setUri] = useState<string>();
  const [missing, setMissing] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [available, setAvailable] = useState(0);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [intrinsic, setIntrinsic] = useState<number>();
  useEffect(() => {
    let active = true;
    let localUri: string | undefined;
    if (photo.file)
      photoUri(photo.file)
        .then((value) => {
          if (active) {
            localUri = value;
            setUri(value);
          } else releaseUri(value);
        })
        .catch(() => {
          if (active) setMissing(true);
        });
    return () => {
      active = false;
      if (localUri) releaseUri(localUri);
    };
  }, [photo.file]);
  if (missing)
    return (
      <Info
        icon="alert"
        text="Photo indisponible sur cet appareil. Rattachez le fichier depuis la galerie."
      />
    );
  const ratio = intrinsic ?? (photo.width && photo.height ? photo.width / photo.height : 1);
  return (
    <View
      onLayout={(e) => setAvailable(e.nativeEvent.layout.width)}
      style={styles.stage}
    >
      <View
        onLayout={(e) => setSize(e.nativeEvent.layout)}
        style={{ width: Math.min(available, 420 * ratio), aspectRatio: ratio }}
      >
        {uri && (
          <Image
            accessibilityLabel="Preuve photographique"
            source={{ uri }}
            style={[StyleSheet.absoluteFill, { width: "100%", height: "100%" }]}
            resizeMode="contain"
            onLoad={event => {
              const {width, height} = event.nativeEvent.source ?? {};
              if (width > 0 && height > 0) setIntrinsic(width/height);
              setLoaded(true);
            }}
            onError={() => setMissing(true)}
          />
        )}
        {!loaded && (
          <ActivityIndicator
            accessibilityLabel="Chargement de la photo"
            color={p.blue}
            style={StyleSheet.absoluteFill}
          />
        )}
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <Svg width="100%" height="100%">
            {photo.marks.map((mark, i) => (
              <Circle
                key={i}
                cx={mark.x * size.width}
                cy={mark.y * size.height}
                r={Math.min(size.width, size.height) * 0.065}
                fill="none"
                stroke="#ff6529"
                strokeWidth={3}
              />
            ))}
          </Svg>
        </View>
        {addMark && loaded && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Marquer un point sur la photo"
            style={StyleSheet.absoluteFill}
            onPress={(e) => {
              const point = e.nativeEvent as typeof e.nativeEvent & {
                offsetX?: number;
                offsetY?: number;
              };
              const x =
                (point.locationX ?? point.offsetX ?? size.width / 2) /
                size.width;
              const y =
                (point.locationY ?? point.offsetY ?? size.height / 2) /
                size.height;
              if (Number.isFinite(x) && Number.isFinite(y))
                addMark({
                  x: Math.max(0, Math.min(1, x)),
                  y: Math.max(0, Math.min(1, y)),
                });
            }}
          />
        )}
      </View>
    </View>
  );
}
export function PhotoReport({ photo, index }: { photo: Photo; index: number }) {
  return (
    <View style={{ gap: 5 }}>
      <PhotoView photo={photo} />
      <Text style={s.sub}>
        Photo {index + 1} ·{" "}
        {photo.marks.length === 0 ? "Aucun repère" : photo.marks.length + (photo.marks.length === 1 ? " repère" : " repères")}
      </Text>
    </View>
  );
}
type Props = {
  control: Control;
  save: (edit: (old: Control) => Partial<Control>) => Promise<boolean>;
  back: () => void;
};
export function Evidence({ control, save, back }: Props) {
  const [selected, select] = useState(control.photos[0]?.id);
  const [issue, setIssue] = useState("");
  const [busy, setBusy] = useState(false);
  const active = useRef(true);
  const picking = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const photo =
    control.photos.find((item) => item.id === selected) ?? control.photos[0];
  async function capture(camera: boolean) {
    if (picking.current) return;
    if (control.photos.length >= 20) {
      setIssue("Vous pouvez joindre jusqu’à 20 photos par contrôle.");
      return;
    }
    picking.current = true;
    setBusy(true);
    setIssue("");
    try {
      if (
        camera &&
        Platform.OS !== "web" &&
        !(await Picker.requestCameraPermissionsAsync()).granted
      ) {
        setIssue(
          "Autorisez la caméra dans les réglages ou choisissez une photo dans la galerie.",
        );
        return;
      }
      const options: Picker.ImagePickerOptions = {
        mediaTypes: ["images"],
        quality: 0.85,
      };
      const result = await (camera
        ? Picker.launchCameraAsync(options)
        : Picker.launchImageLibraryAsync(options));
      if (result.canceled) return;
      const asset = result.assets[0];
      try {
        if (!active.current) return;
        if (!asset.width || !asset.height)
          throw Error("Dimensions indisponibles");
        const id =
          Date.now().toString(36) + "-" + Math.random().toString(36).slice(2);
        const file = await keepPhoto(asset, id);
        if (!active.current) {
          await discardPhoto(file);
          return;
        }
        const item: Photo = {
          id,
          file,
          width: asset.width,
          height: asset.height,
          marks: [],
          received: false,
        };
        select(id);
        await save((c) => ({ photos: [...c.photos, item] }));
      } finally {
        if (Platform.OS === "web" && asset.uri.startsWith("blob:"))
          releaseUri(asset.uri);
      }
    } catch {
      if (active.current)
        setIssue(
          "La photo n’a pas pu être enregistrée. Vérifiez le format, l’espace disponible et les autorisations.",
        );
    } finally {
      picking.current = false;
      if (active.current) setBusy(false);
    }
  }
  function mark(edit: (marks: Mark[]) => Mark[]) {
    void save((c) => ({
      photos: c.photos.map((item) =>
        item.id === photo.id
          ? { ...item, received: false, marks: edit(item.marks) }
          : item,
      ),
    }));
  }
  return (
    <>
      <Title
        over="PREUVES DU CONTRÔLE"
        title="Carnet photo"
        sub={control.title}
      />
      {photo ? (
        <View style={[s.card, s.inner]}>
          <Section
            title="Photo du terrain"
            meta={
              String(control.photos.indexOf(photo) + 1) +
              " / " +
              control.photos.length
            }
          />
          <PhotoView
            key={photo.id}
            photo={photo}
            addMark={(point) => photo.marks.length < 100
              ? mark((marks) => [...marks, point])
              : setIssue("Vous pouvez placer jusqu’à 100 repères par photo.")}
          />
          <Text style={s.sub}>
            {photo.marks.length === 0 ? "Touchez la photo pour entourer un défaut." :
              photo.marks.length === 1 ? "1 repère ajouté. Touchez la photo pour en ajouter un autre." :
                photo.marks.length + " repères ajoutés."}
          </Text>
          {control.photos.length > 1 && (
            <View style={styles.options}>
              {control.photos.map((item, i) => (
                <Option
                  key={item.id}
                  label={"Photo " + (i + 1)}
                  selected={photo.id === item.id}
                  action={() => select(item.id)}
                />
              ))}
            </View>
          )}
          {!!photo.marks.length && (
            <Button
              secondary
              label="Annuler le dernier repère"
              icon="back"
              action={() => mark((marks) => marks.slice(0, -1))}
            />
          )}
          <Button
            secondary
            label="Retirer cette photo"
            icon="remove"
            action={() => {
              void save((c) => ({
                photos: c.photos.filter((item) => item.id !== photo.id),
              }));
            }}
          />
        </View>
      ) : (
        <View style={styles.empty}>
          <Icon name="camera" size={36} color={p.green} />
          <Text style={s.heading}>Aucune photo jointe</Text>
          <Text style={[s.sub, { textAlign: "center" }]}>
            Photographiez le défaut ou choisissez une vue existante pour
            l’annoter.
          </Text>
        </View>
      )}
      {!!issue && <Info icon="alert" text={issue} />}
      <View style={s.section}>
        <Button
          label={busy ? "Ouverture en cours…" : "Prendre une photo"}
          icon="camera"
          disabled={busy}
          action={() => void capture(true)}
        />
        <Button
          secondary
          label="Choisir dans la galerie"
          icon="files"
          disabled={busy}
          action={() => void capture(false)}
        />
      </View>
      <Button label="Retour au contrôle" icon="check" secondary action={back} />
    </>
  );
}
const styles = StyleSheet.create({
  stage: {
    width: "100%",
    alignItems: "center",
    backgroundColor: p.grid,
    borderRadius: 6,
    overflow: "hidden",
  },
  options: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  empty: {
    padding: 24,
    gap: 9,
    alignItems: "center",
    backgroundColor: p.mint,
    borderRadius: 12,
  },
});
