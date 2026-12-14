import type { NetworkState } from "expo-network";

export type Connection = "offline" | "wifi" | "cellular" | "online" | "unknown";
export type SyncPhase = "idle" | "running" | "retry";

export function connectionOf(state: NetworkState): Connection {
  if (state.type === "NONE" || state.isConnected === false || state.isInternetReachable === false) return "offline";
  if (state.type === "WIFI") return "wifi";
  if (state.type === "CELLULAR") return "cellular";
  // Some platforms cannot identify the network. Let the authenticated request decide.
  return state.isConnected || state.isInternetReachable ? "online" : "unknown";
}

/** One pass at a time, including when a new route replaces an in-flight connection. */
export function createAutoSync(
  run: (signal: AbortSignal) => Promise<void>,
  report: (phase: SyncPhase) => void = () => {},
) {
  let available = false;
  let route: Connection | undefined;
  let pending = false;
  let active: AbortController | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let delay = 5_000;
  let disposed = false;

  function cancelRetry() {
    clearTimeout(retry);
    retry = undefined;
  }
  async function drain() {
    if (disposed || !available || active || !pending) return;
    pending = false;
    const controller = active = new AbortController();
    report("running");
    try {
      await run(controller.signal);
      delay = 5_000;
    } catch {
      // A wake received during the failed request must not wait for the old backoff.
      if (!pending && available && !disposed && !controller.signal.aborted) {
        retry = setTimeout(() => { retry = undefined; void drain(); }, delay);
        delay = Math.min(delay * 2, 120_000);
      }
      pending = true;
    } finally {
      active = undefined;
      if (!disposed) {
        if (available && pending && !retry) void drain();
        else report(retry ? "retry" : "idle");
      }
    }
  }
  function wake() {
    if (disposed) return;
    pending = true;
    cancelRetry();
    void drain();
  }
  return {
    wake,
    setAvailable(next: boolean, network?: Connection) {
      if (disposed || (available === next && route === network)) return;
      const handoff = next && available && network !== route;
      available = next;
      route = network;
      if (handoff || !next) active?.abort();
      if (next) { delay = 5_000; wake(); }
      else { cancelRetry(); report("idle"); }
    },
    dispose() {
      disposed = true;
      cancelRetry();
      active?.abort();
    },
  };
}

/** A late probe must never overwrite a newer radio or app lifecycle event. */
export function watchConnection(options: {
  initialActive: boolean;
  probe: () => Promise<NetworkState>;
  onChange: (network: Connection, active: boolean) => void;
}) {
  let active = options.initialActive;
  let revision = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let last: Connection = "unknown";
  function update(state: NetworkState) {
    revision++;
    clearTimeout(timer);
    last = connectionOf(state);
    options.onChange(last, active);
    // Also recover when Android misses a validation event or the listener is unavailable.
    if (active && (last === "offline" || last === "unknown")) timer = setTimeout(probe, 30_000);
  }
  function probe() {
    const start = ++revision;
    void options.probe().then(
      state => { if (revision === start) update(state); },
      () => { if (revision === start) update({}); },
    );
  }
  if (active) probe();
  return {
    update,
    setActive(value: boolean) {
      if (active === value) return;
      active = value;
      revision++;
      clearTimeout(timer);
      if (value) probe();
      else options.onChange(last, false);
    },
    dispose() { revision++; clearTimeout(timer); },
  };
}
