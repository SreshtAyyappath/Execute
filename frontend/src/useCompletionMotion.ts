import { useState, useSyncExternalStore } from "react";
const media = window.matchMedia("(prefers-reduced-motion: reduce)");
const key = "execute.allowCompletionMotion";
function subscribe(listener: () => void) {
  media.addEventListener("change", listener);
  return () => media.removeEventListener("change", listener);
}
export function useCompletionMotion() {
  const reduced = useSyncExternalStore(subscribe, () => media.matches);
  const [override, setOverride] = useState(() => {
    try {
      return localStorage.getItem(key) === "yes";
    } catch {
      return false;
    }
  });
  function setAllowed(allowed: boolean) {
    setOverride(allowed);
    try {
      if (allowed) localStorage.setItem(key, "yes");
      else localStorage.removeItem(key);
    } catch {
      /* Storage may be disabled. Keep the choice for this tab. */
    }
  }
  return { reduced, override, setAllowed };
}
