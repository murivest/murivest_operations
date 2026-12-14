// supabase/functions/send-push/index.ts
// Murivest Operations — Web Push sender.
//
// Two modes:
//   1. Drain (default, called by notification-cron): delivers every queued
//      row in public.push_queue to the recipient's installed devices via
//      VAPID Web Push — the OS notification bar/shade, app closed or not.
//   2. Direct test: body { user_id, title?, body?, url? } sends one push to
//      that user's devices immediately. The caller's JWT must belong to
//      user_id (used by Settings → "Send test notification to this device").
//
// Required secrets (Supabase dashboard → Edge Functions → Secrets, or
// `supabase secrets set ...`):
//   VAPID_PUBLIC_KEY   — must be the SAME key the app uses as
//                        VITE_VAPID_PUBLIC_KEY (a mismatched pair fails delivery)
//   VAPID_PRIVATE_KEY  — keep secret
//   VAPID_SUBJECT      — e.g. mailto:ops@murivest.com (optional)
// SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY / SUPABASE_ANON_KEY are injected.

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
// deno-lint-ignore-file no-explicit-any
import webPush from "npm:web-push@3.6.7";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

type PushPayload = {
  title: string;
  body: string;
  url: string;
  tag?: string;
};

async function deliver(
  supabase: any,
  subs: any[],
  payload: PushPayload,
): Promise<{ delivered: boolean; deadIds: string[]; error?: string }> {
  const deadIds: string[] = [];
  let delivered = false;
  let lastError = "";
  const body = JSON.stringify({
    title: payload.title,
    body: payload.body ?? "",
    url: payload.url || "/app/notifications",
    tag: payload.tag || undefined,
    icon: "/icons/app-icon-192x192.png",
    badge: "/icons/app-icon-192x192.png",
  });

  for (const sub of subs) {
    try {
      await (webPush as any).sendNotification(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        body,
        { TTL: 60 * 60 * 24, urgency: "high" },
      );
      delivered = true;
    } catch (err: any) {
      const status = err?.statusCode;
      lastError = `${status ?? "?"} ${err?.message ?? err}`;
      console.error("Web Push failed:", status, err?.message);
      if (status === 404 || status === 410) deadIds.push(sub.id);
    }
  }

  if (deadIds.length) {
    await supabase.from("push_subscriptions").delete().in("id", deadIds);
  }
  return { delivered, deadIds, error: delivered ? undefined : lastError };
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const vapidPublic = Deno.env.get("VAPID_PUBLIC_KEY");
    const vapidPrivate = Deno.env.get("VAPID_PRIVATE_KEY");
    const vapidSubject = Deno.env.get("VAPID_SUBJECT") || "mailto:ops@murivest.com";

    if (!vapidPublic || !vapidPrivate) {
      return json({ error: "VAPID keys not configured (set VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY secrets)" }, 500);
    }

    (webPush as any).setVapidDetails(vapidSubject, vapidPublic, vapidPrivate);
    const supabase = createClient(supabaseUrl, serviceKey);
    const requestBody = await req.json().catch(() => ({}));

    // ── Direct test mode (single user, caller must be that user) ──────
    if (requestBody.user_id) {
      const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? serviceKey;
      const authHeader = req.headers.get("Authorization") ?? "";
      const bearer = authHeader.replace(/^Bearer\s+/i, "");
      const userClient = createClient(supabaseUrl, anonKey, {
        global: { headers: { Authorization: authHeader } },
      });
      // Pass the token explicitly — there is no stored session in an Edge
      // Function, so getUser() without an argument would always fail.
      const { data: { user } } = await userClient.auth.getUser(bearer);
      if (!user || user.id !== requestBody.user_id) {
        return json({ error: "unauthorized" }, 401);
      }

      const { data: subs, error: subsErr } = await supabase
        .from("push_subscriptions")
        .select("id, endpoint, p256dh, auth")
        .eq("user_id", requestBody.user_id);

      if (subsErr) {
        return json({ error: `Could not read device subscriptions: ${subsErr.message}` }, 500);
      }
      if (!subs?.length) {
        return json({ error: "No device subscription found for this user — enable device notifications first." }, 404);
      }

      const result = await deliver(supabase, subs, {
        title: requestBody.title || "Murivest test notification",
        body: requestBody.body || "Device notifications are working on this device.",
        url: requestBody.url || "/app/dashboard",
        tag: `test-${Date.now()}`,
      });
      return json(
        result.delivered
          ? { sent: subs.length, failed: 0 }
          : { error: `Push delivery failed: ${result.error}` },
        result.delivered ? 200 : 502,
      );
    }

    // ── Drain-mode auth ─────────────────────────────────────────────────
    // verify_jwt=false at the gateway (so CORS preflight passes), so enforce
    // auth here: the service-role key (notification-cron) or any signed-in
    // staff user (browser flush from AppShell). Anonymous callers are refused.
    const bearer = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    if (bearer !== serviceKey) {
      const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? serviceKey;
      const userClient = createClient(supabaseUrl, anonKey, {
        global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
      });
      const { data: { user } } = await userClient.auth.getUser(bearer);
      if (!user) return json({ error: "unauthorized" }, 401);
    }

    // ── Drain mode: deliver the queue ──────────────────────────────────
    const { data: queue, error: qErr } = await supabase
      .from("push_queue")
      .select("id, recipient_id, title, body, url, tag")
      .is("sent_at", null)
      .order("created_at", { ascending: true })
      .limit(50);

    if (qErr) throw qErr;
    if (!queue || queue.length === 0) {
      return json({ sent: 0, failed: 0, skipped: 0 });
    }

    const recipientIds = [...new Set(queue.map((q: any) => q.recipient_id))];
    const { data: subs, error: subsErr } = await supabase
      .from("push_subscriptions")
      .select("id, user_id, endpoint, p256dh, auth")
      .in("user_id", recipientIds);
    // Never mark queue rows sent when the subscription lookup failed —
    // they'd be lost without ever being delivered.
    if (subsErr) throw subsErr;

    const subsByUser = new Map<string, any[]>();
    for (const s of subs ?? []) {
      const list = subsByUser.get(s.user_id) ?? [];
      list.push(s);
      subsByUser.set(s.user_id, list);
    }

    let sent = 0;
    let failed = 0;
    let skipped = 0;
    const doneIds: string[] = [];

    for (const item of queue) {
      const userSubs = subsByUser.get(item.recipient_id) ?? [];
      if (userSubs.length === 0) {
        skipped++;
        doneIds.push(item.id);
        continue;
      }
      const result = await deliver(supabase, userSubs, {
        title: item.title,
        body: item.body ?? "",
        url: item.url || "/app/notifications",
        tag: item.tag,
      });
      if (result.delivered) sent++;
      else failed++;
      doneIds.push(item.id);
    }

    if (doneIds.length) {
      await supabase
        .from("push_queue")
        .update({ sent_at: new Date().toISOString() })
        .in("id", doneIds);
    }

    return json({ sent, failed, skipped, processed: queue.length });
  } catch (err: any) {
    console.error("send-push error:", err);
    return json({ error: err?.message ?? "unknown error" }, 500);
  }
});

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}
