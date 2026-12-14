import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import { addNetworkStateListener, getNetworkStateAsync } from "expo-network";
import { createAutoSync, watchConnection, type Connection, type SyncPhase } from "./autoSync";
import { registerQueue } from "./backgroundSync";

export function useAutoSync(queue: "portal" | "field", scope: string, sync: (signal: AbortSignal) => Promise<void>) {
  const [connection, setConnection] = useState<Connection>("unknown");
  const [phase, setPhase] = useState<SyncPhase>("idle");
  const latest = useRef(sync);
  useLayoutEffect(() => { latest.current = sync; });
  const runner = useRef<ReturnType<typeof createAutoSync> | null>(null);
  const running = useRef(Promise.resolve());
  useEffect(() => {
    setPhase("idle");
    let background: AbortController | undefined;
    function run(signal: AbortSignal) {
      const next = running.current.then(() => {
        if (!signal.aborted) return latest.current(signal);
      });
      running.current = next.catch(() => {});
      return next;
    }
    const worker = createAutoSync(run, setPhase);
    runner.current = scope ? worker : null;
    const unregister = registerQueue(queue, scope ? async signal => {
      if (signal.aborted || background) return;
      background = new AbortController();
      const abort = () => background?.abort();
      signal.addEventListener("abort", abort);
      try { await run(background.signal); }
      finally { signal.removeEventListener("abort", abort); background = undefined; }
    } : undefined);
    const watcher = watchConnection({
      initialActive: AppState.currentState !== "background" && AppState.currentState !== "inactive",
      probe: getNetworkStateAsync,
      onChange(network, active) {
        setConnection(network);
        if (network === "offline" || active) background?.abort();
        worker.setAvailable(!!scope && active && network !== "offline", network);
      },
    });
    const listener = addNetworkStateListener(watcher.update);
    const lifecycle = AppState.addEventListener("change", state => watcher.setActive(state === "active"));
    return () => {
      watcher.dispose();
      worker.dispose();
      background?.abort();
      unregister();
      runner.current = null;
      listener.remove();
      lifecycle.remove();
    };
  }, [queue, scope]);
  const wake = useCallback(() => runner.current?.wake(), []);
  return {wake, connection, phase};
}
