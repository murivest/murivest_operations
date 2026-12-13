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

const VAPID_PUBLIC_KEY = import.meta.env["VITE_VAPID_PUBLIC_KEY"] as string | undefined;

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
  const rawData = window.atob(base64);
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
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY) as BufferSource,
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

export async function unsubscribeFromPush(): Promise<void> {
  if (!isPushSupported()) return;
  const registration = await navigator.serviceWorker.getRegistration();
  const subscription = registration ? await registration.pushManager.getSubscription() : null;
  if (!subscription) return;
  const endpoint = subscription.endpoint;
  await subscription.unsubscribe();
  await newTables.from("push_subscriptions").delete().eq("endpoint", endpoint);
}
