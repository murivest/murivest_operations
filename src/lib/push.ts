// src/lib/push.ts
// Murivest Operations — device (Web Push) notifications + PWA install helpers.
//
// Staff install the app on their phone/computer ("Add to Home Screen" /
// Install app), enable notifications on the device, and task / outcome /
// inquiry / appointment reminders then appear in the OS notification
// bar/shade like social-media app notifications — even with the app closed.
// Delivery: notifications table → push_queue (DB trigger) → send-push edge
// function (VAPID) → service worker (public/sw.js) → device notification.

import { newTables } from "./queries";

function sanitizeVapidKey(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  // Env values sometimes arrive with surrounding quotes or whitespace when
  // pasted into dashboards — strip them so atob() never chokes on the key.
  const cleaned = raw.trim().replace(/^["']+|["']+$/g, "").replace(/\s+/g, "");
  return cleaned || undefined;
}

// Fallback public key (VAPID public keys are public by design; the env var
// takes precedence when set). Keeps device notifications working on hosts
// whose build env lacks VITE_VAPID_PUBLIC_KEY.
const VAPID_PUBLIC_KEY =
  sanitizeVapidKey(import.meta.env["VITE_VAPID_PUBLIC_KEY"] as string | undefined) ??
  "BGgE9WQnJE5LDP6XN1jWRyFtqECQ0a3VH-pHjxwJzsxVvxSuYJXgRyIGr_ImnnkExCCPRuf83E8Gd2zkdTUuiqo";

export function isPushSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

export function isStandalone(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

export function isIOS(): boolean {
  if (typeof window === "undefined") return false;
  return /iphone|ipad|ipod/i.test(window.navigator.userAgent);
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  let rawData: string;
  try {
    rawData = window.atob(base64);
  } catch {
    throw new Error(
      "Device notifications are misconfigured on the server (the public key is invalid). Please tell your administrator.",
    );
  }
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i++) outputArray[i] = rawData.charCodeAt(i);
  return outputArray;
}

export type PushStatus = {
  supported: boolean;
  configured: boolean;
  permission: NotificationPermission | "unsupported";
  subscribed: boolean;
};

export async function getPushStatus(): Promise<PushStatus> {
  if (!isPushSupported()) {
    return { supported: false, configured: Boolean(VAPID_PUBLIC_KEY), permission: "unsupported", subscribed: false };
  }
  const registration = await navigator.serviceWorker.getRegistration();
  const subscription = registration ? await registration.pushManager.getSubscription() : null;
  return {
    supported: true,
    configured: Boolean(VAPID_PUBLIC_KEY),
    permission: Notification.permission,
    subscribed: Boolean(subscription),
  };
}

/** Ask permission (must be called from a user gesture) and subscribe this
 *  device, storing the subscription so send-push can target it. */
export async function subscribeToPush(userId: string): Promise<void> {
  if (!isPushSupported()) throw new Error("This browser does not support device notifications.");
  if (!VAPID_PUBLIC_KEY) {
    throw new Error("Device notifications are not configured yet (missing VITE_VAPID_PUBLIC_KEY).");
  }

  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    throw new Error("Notification permission was not granted on this device.");
  }

  const registration = await navigator.serviceWorker.ready;
  let subscription = await registration.pushManager.getSubscription();
  if (!subscription) {
    const applicationServerKey = urlBase64ToUint8Array(VAPID_PUBLIC_KEY);
    if (applicationServerKey.length !== 65) {
      throw new Error(
        "Device notifications are misconfigured on the server (the public key is invalid). Please tell your administrator.",
      );
    }
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: applicationServerKey as BufferSource,
    });
  }

  const json = subscription.toJSON();
  const keys = json.keys ?? {};
  const { error } = await newTables.from("push_subscriptions").upsert(
    {
      user_id: userId,
      endpoint: subscription.endpoint,
      p256dh: keys["p256dh"] ?? "",
      auth: keys["auth"] ?? "",
      user_agent: window.navigator.userAgent,
      last_seen_at: new Date().toISOString(),
    },
    { onConflict: "endpoint" },
  );
  if (error) throw error;
}

/**
 * Mandatory-start helper: when permission was already granted on this device
 * (e.g. via the desktop-notification prompt) but no push subscription exists
 * yet, subscribe silently — no extra tap needed. Returns true when this
 * device ends up subscribed. Never prompts.
 */
export async function ensurePushSubscribed(userId: string): Promise<boolean> {
  if (!isPushSupported() || !VAPID_PUBLIC_KEY) return false;
  const status = await getPushStatus();
  if (status.subscribed) return true;
  if (status.permission !== "granted") return false;
  await subscribeToPush(userId);
  return true;
}

export async function unsubscribeFromPush(): Promise<void> {
  if (!isPushSupported()) return;
  const registration = await navigator.serviceWorker.getRegistration();
  const subscription = registration ? await registration.pushManager.getSubscription() : null;
  if (!subscription) return;
  const endpoint = subscription.endpoint;
  await subscription.unsubscribe();
  await newTables.from("push_subscriptions").delete().eq("endpoint", endpoint);
}

/** Send an immediate test push to this user's devices via send-push
 *  (direct mode). Throws with the server's message on failure so the UI can
 *  show exactly what went wrong (missing subscription, VAPID mismatch…). */
export async function sendTestPush(userId: string): Promise<void> {
  const { data, error } = await newTables.functions.invoke("send-push", {
    body: {
      user_id: userId,
      title: "Murivest test notification",
      body: "Device notifications are working on this device.",
      url: "/app/dashboard",
    },
  });
  if (error) {
    // functions.invoke collapses non-2xx responses into a generic
    // FunctionsHttpError — read the server's JSON body for the real reason.
    let message =
      (data as { error?: string } | null)?.error ??
      (error as { message?: string })?.message ??
      "Test push failed.";
    const context = (error as { context?: Response })?.context;
    if (context?.clone) {
      try {
        const body = (await context.clone().json()) as { error?: string };
        if (body?.error) message = body.error;
      } catch {
        // Non-JSON error body — keep the generic message.
      }
    }
    throw new Error(message);
  }
  if ((data as { error?: string } | null)?.error) {
    throw new Error((data as { error: string }).error);
  }
}

/** Flush the queued device pushes now (drain mode). Best-effort: the cron
 *  also does this every 2 minutes; calling from any open staff client keeps
 *  delivery working even if the cron schedule is missing. */
export async function flushPushQueue(): Promise<void> {
  try {
    await newTables.functions.invoke("send-push", { body: {} });
  } catch {
    // Function may not be deployed yet — cron will drain when it is.
  }
}
