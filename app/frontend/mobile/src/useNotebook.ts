import { useCallback, useEffect, useRef, useState } from "react";
import { type Mission } from "./model";
import { discardPhoto } from "./media";
import { loadMissions, saveMissions } from "./storage";
import { withPortalLock } from "./portalStore";

function files(missions: Mission[]) {
  return new Set(
    missions.flatMap((m) =>
      m.controls.flatMap((c) =>
        c.photos.flatMap((p) => (p.file ? [p.file] : [])),
      ),
    ),
  );
}
export function useNotebook() {
  const [missions, show] = useState<Mission[]>([]);
  const [ready, setReady] = useState(false);
  const [storageIssue, setIssue] = useState(false);
  const [attempt, retryLoad] = useState(0);
  const current = useRef(missions);
  const saved = useRef<Mission[]>([]);
  const writes = useRef(Promise.resolve());
  const unsavedFiles = useRef(new Map<string,{id: string; content: string}>());
  const change = useCallback((edit: (list: Mission[]) => Mission[], file?: {id: string; content: string}) => {
    const next = edit(current.current);
    current.current = next;
    show(next);
    const write = writes.current.then(async () => {
      if (file) unsavedFiles.current.set(file.id, file);
      await saveMissions(next, [...unsavedFiles.current.values()]);
      unsavedFiles.current.clear();
      const before = files(saved.current);
      const after = files(next);
      saved.current = next;
      setIssue(false);
      await Promise.allSettled(
        [...before].filter((key) => !after.has(key)).map(discardPhoto),
      );
    });
    writes.current = write.catch(() => setIssue(true));
    return write.then(
      () => true,
      () => false,
    );
  }, []);
  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const restored = await withPortalLock(loadMissions);
        if (!active) return;
        saved.current = restored;
        const persisted = await change(() => restored);
        if (active && persisted) setReady(true);
      } catch {
        if (active) setIssue(true);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [attempt, change]);
  function retry() {
    if (ready) void change((list) => list);
    else {
      setIssue(false);
      retryLoad((value) => value + 1);
    }
  }
  return { missions, change, ready, storageIssue, retry };
}
