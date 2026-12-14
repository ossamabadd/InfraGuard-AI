import {useEffect, useRef} from "react";

/** Keep the active list fresh without polling a hidden tab or resetting the current detail. */
export function useRefresh(enabled: boolean, reload: (signal: AbortSignal) => Promise<void>) {
  const latest = useRef(reload);
  useEffect(() => {latest.current = reload;});
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    let pending = false;
    const run = async () => {
      if (document.hidden || !navigator.onLine || pending || controller.signal.aborted) return;
      pending = true;
      try {await latest.current(controller.signal);}
      finally {pending = false;}
    };
    const timer = window.setInterval(run, 20_000);
    document.addEventListener("visibilitychange", run);
    window.addEventListener("online", run);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", run);
      window.removeEventListener("online", run);
    };
  }, [enabled]);
}
