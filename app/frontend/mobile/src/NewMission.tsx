import React, { useState } from "react";
import { Text, TextInput, View } from "react-native";
import { createMission, equipmentTypes, type Kind, type Mission } from "./model";
import { Button, Info, Option, Section, Title, s } from "./ui";

const fields = [
  { key: "title", label: "Nom de l’équipement" },
  { key: "code", label: "Référence" },
  { key: "zone", label: "Zone" },
] as const;

export function NewMission({ save }: { save: (mission: Mission) => void }) {
  const [values, setValues] = useState({ title: "", code: "", zone: "" });
  const [kind, setKind] = useState<Kind>("footing");
  const [invalid, setInvalid] = useState(false);
  function submit() {
    const { title, code, zone } = values;
    if (!title.trim() || !code.trim() || !zone.trim()) {
      setInvalid(true);
      return;
    }
    save(createMission({ title: title.trim(), code: code.trim(), zone: zone.trim(), kind }));
  }
  return (
    <>
      <Title title="Nouvelle inspection" sub="Ajoutez l’équipement à contrôler sur cet appareil." />
      <View style={[s.card, s.inner]}>
        {fields.map(({ key, label }) => (
          <View key={key} style={{ gap: 6 }}>
            <Text style={s.bold}>{label}</Text>
            <TextInput
              accessibilityLabel={label}
              value={values[key]}
              onChangeText={(value) => {
                setValues((previous) => ({ ...previous, [key]: value }));
                setInvalid(false);
              }}
              maxLength={100}
              style={[s.body, s.input]}
            />
          </View>
        ))}
        <Section title="Type d’équipement" />
        <View style={s.segment}>
          {(Object.keys(equipmentTypes) as Kind[]).map((key) => (
            <Option key={key} label={equipmentTypes[key]} selected={key === kind} segmented action={() => setKind(key)} />
          ))}
        </View>
      </View>
      {invalid && <Info text="Renseignez le nom, la référence et la zone de l’équipement." icon="alert" />}
      <Button label="Créer l’inspection" icon="plus" action={submit} />
    </>
  );
}
