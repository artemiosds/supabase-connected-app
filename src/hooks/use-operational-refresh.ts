import { useEffect } from "react";

const INTERVAL = 5 * 60 * 1000;
const MIN_GAP = 30 * 1000;

/** Refresh only while the application is visible and a prior read has finished. */
export function useOperationalRefresh(refresh: () => void, enabled: boolean, pending: boolean) {
  useEffect(() => {
    if (!enabled || pending) return;
    let last = Date.now();
    function update(force = false) {
      if (document.visibilityState !== "visible") return;
      const now = Date.now();
      if (!force && now - last < MIN_GAP) return;
      last = now;
      refresh();
    }
    const onFocus = () => update();
    const onChange = () => update(true);
    const timer = window.setInterval(onFocus, INTERVAL);
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    window.addEventListener("primus:renewal-followup", onChange);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
      window.removeEventListener("primus:renewal-followup", onChange);
    };
  }, [enabled, pending, refresh]);
}
