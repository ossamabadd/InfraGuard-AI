import { Database, Model, Q, appSchema, tableSchema } from "@nozbe/watermelondb";
import SQLiteAdapter from "@nozbe/watermelondb/adapters/sqlite";
import LokiJSAdapter from "@nozbe/watermelondb/adapters/lokijs";
import { createTable, schemaMigrations } from "@nozbe/watermelondb/Schema/migrations";
import SQLiteStorage from "expo-sqlite/kv-store";
import { isRunningInExpoGo } from "expo";
import { restoreMissions, type Mission } from "./model";
import * as preview from "./storage.preview";

class Inspection extends Model {
  static table = "inspections";
  get snapshot() {
    return this._getRaw("snapshot") as string;
  }
  set snapshot(value: string) {
    this._setRaw("snapshot", value);
  }
}
const fileTable = {
  name: "dossier_parts",
  columns: [
    { name: "mission_id", type: "string" as const, isIndexed: true },
    { name: "part", type: "number" as const },
    { name: "content", type: "string" as const },
  ],
};
class DossierPart extends Model {
  static table = fileTable.name;
  get content() { return this._getRaw("content") as string; }
  fill(id: string, part: number, content: string) {
    this._setRaw("mission_id", id);
    this._setRaw("part", part);
    this._setRaw("content", content);
  }
}
// Expo Go supplies SQLite. Use it as the persistence adapter for Watermelon's JS driver.
const persistence = {
  loadDatabase(name: string, done: (data: string | null | Error) => void) {
    void SQLiteStorage.getItemAsync(name).then(done, done);
  },
  saveDatabase(name: string, value: string, done: (error?: Error) => void) {
    void SQLiteStorage.setItemAsync(name, value).then(() => done(), done);
  },
  deleteDatabase(name: string, done: (error?: Error) => void) {
    void SQLiteStorage.removeItemAsync(name).then(() => done(), done);
  },
};
const expoGo = isRunningInExpoGo();
let database: Database | undefined;
function db() {
  if (!database) {
    const schema = appSchema({
      version: 2,
      tables: [
        tableSchema({
          name: "inspections",
          columns: [{ name: "snapshot", type: "string" }],
        }), tableSchema(fileTable),
      ],
    });
    const options = {schema, dbName: "infraguard_terrain",
      migrations: schemaMigrations({migrations: [{toVersion: 2, steps: [createTable(fileTable)]}]})};
    const extraLokiOptions = { adapter: persistence, autosave: false };
    const adapter = expoGo
      ? new LokiJSAdapter({...options, useWebWorker: false, useIncrementalIndexedDB: false, extraLokiOptions})
      : new SQLiteAdapter({...options, jsi: false});
    database = new Database({adapter, modelClasses: [Inspection, DossierPart]});
  }
  return database;
}
export async function loadMissions(): Promise<Mission[]> {
  const rows = await db().get<Inspection>("inspections").query().fetch();
  return rows.length
    ? restoreMissions(rows.map((row) => JSON.parse(row.snapshot)))
    : preview.loadMissions();
}
export async function storedFile(id: string): Promise<string | undefined> {
  const parts = await db().get<DossierPart>(fileTable.name)
    .query(Q.where("mission_id", id), Q.sortBy("part", Q.asc)).fetch();
  return parts.length ? parts.map(part => part.content).join("") : undefined;
}
export async function readDossierFile(id: string) {
  const content = await storedFile(id);
  if (content === undefined) throw Error("Le fichier du dossier est introuvable sur cet appareil.");
  return content;
}
async function prepareFile(id: string, content?: string): Promise<Model[]> {
  const parts = db().get<DossierPart>(fileTable.name);
  const previous = await parts.query(Q.where("mission_id", id)).fetch();
  const changes = previous.map(part => part.prepareDestroyPermanently());
  // Keep each row below Android's SQLite cursor window, including UTF-8 text.
  const size = 128 * 1024;
  for (let i = 0; content && i < content.length;) {
    let end = Math.min(i + size, content.length);
    if (end < content.length && /[\uD800-\uDBFF]/.test(content[end - 1])) end--;
    changes.push(parts.prepareCreate(part => part.fill(id, i, content.slice(i, end))));
    i = end;
  }
  return changes;
}
function durableWrite(action: () => Promise<void>) {
  const database = db();
  return database.write(async () => {
    await action();
    if (!expoGo) return;
    let flushed: Promise<void> | undefined;
    await database.adapter.unsafeExecute({loki: store => {
      flushed = new Promise<void>((resolve, reject) =>
        store.saveDatabase((error?: Error) => error ? reject(error) : resolve()));
    }});
    await flushed;
  });
}
export function writeStoredFile(id: string, content?: string) {
  return durableWrite(async () => { await db().batch(await prepareFile(id, content)); });
}
export async function loadFieldBook(subject: string) {
  const current = await storedFile("field:" + subject);
  if (current !== undefined) return current;
  const legacy = await preview.loadFieldBook(subject);
  if (legacy) await saveFieldBook(subject, legacy);
  return legacy;
}
export const saveFieldBook = (subject: string, raw: string) => writeStoredFile("field:" + subject, raw);
export async function saveMissions(missions: Mission[], files: {id: string; content: string}[] = []) {
  const database = db();
  const table = database.get<Inspection>("inspections");
  await durableWrite(async () => {
    const rows = new Map(
      (await table.query().fetch()).map((row) => [row.id, row]),
    );
    const changes: Model[] = [];
    for (const file of files) changes.push(...await prepareFile(file.id, file.content));
    for (const mission of missions) {
      const snapshot = JSON.stringify(mission);
      const row = rows.get(mission.id);
      if (!row)
        changes.push(
          table.prepareCreate((record) => {
            record._raw.id = mission.id;
            record.snapshot = snapshot;
          }),
        );
      else if (row.snapshot !== snapshot)
        changes.push(
          row.prepareUpdate((record) => {
            record.snapshot = snapshot;
          }),
        );
      rows.delete(mission.id);
    }
    await database.batch(
      ...changes,
      ...Array.from(rows.values(), (row) => row.prepareDestroyPermanently()),
    );
  });
}
