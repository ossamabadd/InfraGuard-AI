import { Database, Model, appSchema, tableSchema } from "@nozbe/watermelondb";
import SQLiteAdapter from "@nozbe/watermelondb/adapters/sqlite";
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
const expoGo = isRunningInExpoGo();
let database: Database | undefined;
function db() {
  if (!database) {
    const schema = appSchema({
      version: 1,
      tables: [
        tableSchema({
          name: "inspections",
          columns: [{ name: "snapshot", type: "string" }],
        }),
      ],
    });
    database = new Database({
      adapter: new SQLiteAdapter({
        schema,
        dbName: "infraguard_terrain",
        jsi: false,
      }),
      modelClasses: [Inspection],
    });
  }
  return database;
}
export async function loadMissions(): Promise<Mission[]> {
  if (expoGo) return preview.loadMissions();
  const rows = await db().get<Inspection>("inspections").query().fetch();
  return rows.length
    ? restoreMissions(rows.map((row) => JSON.parse(row.snapshot)))
    : preview.loadMissions();
}
export async function saveMissions(missions: Mission[]) {
  if (expoGo) return preview.saveMissions(missions);
  const database = db();
  const table = database.get<Inspection>("inspections");
  await database.write(async () => {
    const rows = new Map(
      (await table.query().fetch()).map((row) => [row.id, row]),
    );
    const changes: Inspection[] = [];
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
