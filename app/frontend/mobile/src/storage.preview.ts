import AsyncStorage from "@react-native-async-storage/async-storage";
import { restoreMissions, type Mission } from "./model";

const key = "infraguard.field-notebook.v3";
export async function loadMissions(): Promise<Mission[]> {
  const raw =
    (await AsyncStorage.getItem(key)) ??
    (await AsyncStorage.getItem("infraguard.visual-review.v2"));
  return raw === null ? [] : restoreMissions(JSON.parse(raw));
}
export function saveMissions(missions: Mission[]) {
  return AsyncStorage.setItem(key, JSON.stringify(missions));
}
export const loadFieldBook = (subject: string) => AsyncStorage.getItem("infraguard.connected.v1." + subject);
export const saveFieldBook = (subject: string, raw: string) => AsyncStorage.setItem("infraguard.connected.v1." + subject, raw);
