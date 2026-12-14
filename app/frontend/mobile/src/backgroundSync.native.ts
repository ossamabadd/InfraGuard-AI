import { AppState, Platform } from "react-native";
import { isRunningInExpoGo } from "expo";
import * as TaskManager from "expo-task-manager";
import * as BackgroundTask from "expo-background-task";
import { getNetworkStateAsync } from "expo-network";
import { connectionOf } from "./autoSync";
import { syncSavedPortal } from "./portalStore";
import { syncSavedField } from "./fieldStore";

const name = "infraguard.sync.v1";
type Queue = "portal" | "field";
type Handler = (signal: AbortSignal) => Promise<void>;
const mounted = new Map<Queue, Handler | undefined>();
const {Success, Failed} = BackgroundTask.BackgroundTaskResult;
const nativeBuild = !isRunningInExpoGo();

if (nativeBuild) {
  TaskManager.defineTask(name, async ({error}) => {
    if (error) return Failed;
    if (AppState.currentState === "active") return Success;
    const controller = new AbortController();
    const stop = () => controller.abort();
    const lifecycle = AppState.addEventListener("change", state => { if (state === "active") stop(); });
    const expiry = Platform.OS === "ios" ? BackgroundTask.addExpirationListener(stop) : undefined;
    try {
      const network = await getNetworkStateAsync().catch(() => ({}));
      if (connectionOf(network) === "offline" || controller.signal.aborted) return Success;
      // A mounted UI owns its in-memory copies. A cold launch can only use
      // explicitly linked accounts. Local biometric access never grants a token.
      const portal = mounted.has("portal") ? mounted.get("portal") : syncSavedPortal;
      const field = mounted.has("field") ? mounted.get("field") : syncSavedField;
      const results = await Promise.allSettled([portal?.(controller.signal), field?.(controller.signal)]);
      return results.some(result => result.status === "rejected") ? Failed : Success;
    } finally {
      lifecycle.remove();
      expiry?.remove();
    }
  });
}

async function schedule() {
  if (await TaskManager.isAvailableAsync() && !await TaskManager.isTaskRegisteredAsync(name) &&
      await BackgroundTask.getStatusAsync() === BackgroundTask.BackgroundTaskStatus.Available) {
    await BackgroundTask.registerTaskAsync(name, {minimumInterval: 15});
  }
}

let scheduling: Promise<void> | undefined;
export function registerQueue(queue: Queue, run?: Handler) {
  if (!nativeBuild) return () => {};
  mounted.set(queue, run);
  if (run) scheduling ??= schedule().catch(() => { /* Foreground sync remains available. */ })
    .finally(() => { scheduling = undefined; });
  return () => { if (mounted.get(queue) === run) mounted.delete(queue); };
}
