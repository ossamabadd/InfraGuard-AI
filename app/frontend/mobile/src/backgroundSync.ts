// The browser preview is local-only. Metro selects backgroundSync.native.ts on a phone.
export function registerQueue(_name: "portal" | "field", _run?: (signal: AbortSignal) => Promise<void>) {
  return () => {};
}
