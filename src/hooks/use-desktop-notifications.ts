import { useEffect } from "react";
import { useAuth } from "@/lib/auth";
import { supabase } from "@/integrations/supabase/client";

export function useDesktopNotifications() {
  const { session } = useAuth();

  useEffect(() => {
    if (!session) return;

    // Request permission on first load
    if ("Notification" in window && Notification.permission === "default") {
      Notification.requestPermission();
    }
  }, [session]);

  const notify = (title: string, options?: NotificationOptions) => {
    showDesktopNotification(title, options?.body ?? null, options?.tag);
  };

  return { notify };
}

function showDesktopNotification(title: string, body?: string | null, tag?: string) {
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  const options: NotificationOptions = {
    icon: "/icons/app-icon-192x192.png",
    badge: "/icons/app-icon-192x192.png",
  };
  if (body) options.body = body;
  if (tag) options.tag = tag;
  // Prefer the service worker (renders in the OS notification bar/shade and
  // deep-links on click); fall back to a plain page Notification.
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.ready
      .then((registration) => registration.showNotification(title, { ...options, data: { url: "/app/notifications" } }))
      .catch(() => {
        try {
          new Notification(title, options);
        } catch {
          // Notification construction unavailable — in-app bell still shows it.
        }
      });
  } else {
    try {
      new Notification(title, options);
    } catch {
      // Notification construction unavailable — in-app bell still shows it.
    }
  }
}

export function useNotificationListener() {
  const { session, profile } = useAuth();

  useEffect(() => {
    if (!session || !profile) return;

    if ("Notification" in window && Notification.permission === "default") {
      Notification.requestPermission();
    }

    // Listen for new in-app notifications and mirror them as web/desktop
    // notifications ("everything" rule: unknown types notify too, unless a
    // matching per-type preference explicitly turns them off).
    const channel = supabase
      .channel("notifications")
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "notifications",
          filter: `recipient_id=eq.${profile.id}`,
        },
        (payload) => {
          const notification = payload.new as {
            id: string;
            title: string;
            body: string | null;
            type: string;
          };

          if (!profile.desktop_notifications) return;

          const prefs = profile as unknown as Record<string, unknown>;
          const hasPref = (key: string) => prefs[key] === true;
          const type = notification.type;

          let shouldNotify: boolean;
          if (type === "task_assigned" || type === "task_comment") {
            shouldNotify = hasPref("notify_task_assigned");
          } else if (type === "task_overdue" || type === "task_deadline") {
            shouldNotify = hasPref("notify_task_deadline");
          } else if (type.startsWith("appointment_")) {
            shouldNotify = hasPref("notify_appointment");
          } else if (type.startsWith("outcome_")) {
            shouldNotify = prefs["notify_outcomes"] !== false;
          } else if (type.startsWith("followup_")) {
            shouldNotify = hasPref("notify_followup");
          } else if (type.startsWith("escalation_")) {
            shouldNotify = hasPref("notify_escalation");
          } else if (type.startsWith("training_") || type.startsWith("deal_revenue_")) {
            shouldNotify = prefs["notify_training"] !== false;
          } else if (type.startsWith("login_reminder") || type.startsWith("hr_login_warning")) {
            shouldNotify = prefs["notify_login_reminders"] !== false;
          } else if (type === "management_message") {
            shouldNotify = hasPref("notify_management_message");
          } else if (type === "record_correction") {
            shouldNotify = hasPref("notify_record_correction");
          } else if (type.startsWith("property_")) {
            shouldNotify = hasPref("notify_property_review");
          } else if (type === "announcement") {
            shouldNotify = hasPref("notify_announcement");
          } else if (type.startsWith("md_audit_") || type.startsWith("onboarding_")) {
            shouldNotify = true;
          } else {
            // New occurrence types default to notifying — desktop prompts
            // cover everything unless the user opted out above.
            shouldNotify = true;
          }

          if (shouldNotify) {
            showDesktopNotification(notification.title, notification.body, notification.id);
          }
        },
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [session, profile]);
}
