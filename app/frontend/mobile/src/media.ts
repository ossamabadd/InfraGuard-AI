import type { ImagePickerAsset } from "expo-image-picker";

let opened: Promise<IDBDatabase> | undefined;
function database() {
  if (!opened)
    opened = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("infraguard-evidence", 1);
      request.onupgradeneeded = () =>
        request.result.createObjectStore("photos");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => {
        opened = undefined;
        reject(request.error);
      };
    });
  return opened;
}
async function transaction<T>(
  mode: IDBTransactionMode,
  operation: (store: IDBObjectStore) => IDBRequest<T>,
) {
  const db = await database();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction("photos", mode);
    const request = operation(tx.objectStore("photos"));
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = tx.onerror = () => reject(tx.error);
  });
}
export async function keepPhoto(asset: ImagePickerAsset, id: string) {
  const blob = asset.file ?? (await (await fetch(asset.uri)).blob());
  if (!blob.size || !asset.width || !asset.height)
    throw Error("Image illisible");
  await transaction("readwrite", (store) => store.put(blob, id));
  return id;
}
export async function photoUri(key: string): Promise<string> {
  const blob = await transaction("readonly", (store) => store.get(key));
  if (!(blob instanceof Blob)) throw Error("Photo introuvable");
  return URL.createObjectURL(blob);
}
export function releaseUri(uri: string) {
  URL.revokeObjectURL(uri);
}
export async function discardPhoto(key: string) {
  await transaction("readwrite", (store) => store.delete(key));
}
