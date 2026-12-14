import { Directory, File, Paths } from "expo-file-system";
import type { ImagePickerAsset } from "expo-image-picker";
import { storedFile, writeStoredFile } from "./storage.native";

const folder = () => new Directory(Paths.document, "inspection-photos");
function localFile(key: string) {
  if (!/^[a-zA-Z0-9_-]+\.[a-zA-Z0-9]+$/.test(key))
    throw Error("Référence photo invalide");
  return new File(folder(), key);
}
export async function keepPhoto(asset: ImagePickerAsset, id: string) {
  const source = new File(asset.uri);
  const extension = /^\.[a-z0-9]{1,6}$/i.test(source.extension)
    ? source.extension
    : ".jpg";
  const name = id + extension;
  folder().create({ intermediates: true, idempotent: true });
  const target = localFile(name);
  await source.copy(target);
  if (!target.size) throw Error("Photo vide");
  await writeStoredFile("photo:" + name, await target.base64());
  return name;
}
export async function photoUri(key: string): Promise<string> {
  const file = localFile(key);
  if (!file.exists) {
    const content = await storedFile("photo:" + key);
    if (!content) throw Error("Photo introuvable");
    folder().create({ intermediates: true, idempotent: true });
    await file.write(content, {encoding: "base64"});
  }
  return file.uri;
}
export function releaseUri(_uri: string) {
  /* Native file URIs are owned by the notebook. */
}
export async function discardPhoto(key: string) {
  const file = localFile(key);
  await writeStoredFile("photo:" + key);
  if (file.exists) file.delete();
}
