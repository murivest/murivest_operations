import { useEffect } from "react";

import { useAuth } from "@/lib/auth";
import { newTables } from "@/lib/queries";

const ACTIVITY_WRITE_INTERVAL_MS = 60_000;
const ACTIVITY_EVENTS = ["pointerdown", "keydown", "touchstart", "scroll", "focus", "click"] as const;

/**
 * Records the last time the signed-in staff member actually interacted with
 * the operations app. Sessions persist ("stay logged in"), so login time is
 * no longer a reliable activity signal. The inactivity reminder checks read
 * profiles.last_active_at, which this tracker updates (at most once a minute).
 */
export function AppActivityTracker() {
  const { session } = useAuth();
  const userId = session?.user.id ?? null;

  useEffect(() => {
    if (!userId || typeof window === "undefined") return;
    let disposed = false;
    let lastWrittenAt = 0;
    let inFlight = false;
    let queued = false;

    async function writeActivity(force = false) {
      if (disposed) return;
      const now = Date.now();
      if (!force && now - lastWrittenAt < ACTIVITY_WRITE_INTERVAL_MS) return;
      if (inFlight) {
        queued = true;
        return;
      }
      inFlight = true;
      lastWrittenAt = now;
      const { error } = await newTables
        .from("profiles")
        .update({ last_active_at: new Date().toISOString() })
        .eq("id", userId);
      inFlight = false;
      if (error) {
        lastWrittenAt = 0;
        return;
      }
      if (queued) {
        queued = false;
        if (Date.now() - lastWrittenAt >= ACTIVITY_WRITE_INTERVAL_MS) void writeActivity(false);
      }
    }

    // Opening the app while signed in is itself interaction.
    void writeActivity(true);

    const onActivity = () => {
      void writeActivity(false);
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") void writeActivity(false);
    };

    for (const eventName of ACTIVITY_EVENTS) {
      window.addEventListener(eventName, onActivity, { passive: true, capture: true });
    }
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      disposed = true;
      for (const eventName of ACTIVITY_EVENTS) {
        window.removeEventListener(eventName, onActivity, { capture: true });
      }
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [userId]);

  return null;
}
