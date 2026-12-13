// supabase/functions/send-push/index.ts
// Murivest Operations — Web Push sender.
//
// Drains public.push_queue (every row queued by the notifications trigger in
// migration 20261212000011) and delivers each one to the recipient's installed
// devices via VAPID Web Push — the OS notification bar/shade on phones and
// computers, even when the app is closed. Called by notification-cron next to
// send-email; can also be invoked directly (service role) to flush on demand.
//
// Required secrets (Supabase dashboard → Edge Functions →Secrets, or
// `supabase secrets set ...`):
//   VAPID_PUBLIC_KEY   — same key exposed to the app as VITE_VAPID_PUBLIC_KEY
//   VAPID_PRIVATE_KEY  — generate once (see README in this folder's history /
//                        `npx web-push generate-vapid-keys`), keep secret
//   VAPID_SUBJECT      — e.g. mailto:ops@murivest.com (optional, defaults below)
// SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY are injected automatically.

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
// deno-lint-ignore-file no-explicit-any
import webPush from "npm:web-push@3.6.7";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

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
    const { data: subs } = await supabase
      .from("push_subscriptions")
      .select("id, user_id, endpoint, p256dh, auth")
      .in("user_id", recipientIds);

    const subsByUser = new Map<string, any[]>();
    for (const s of subs ?? []) {
      const list = subsByUser.get(s.user_id) ?? [];
      list.push(s);
      subsByUser.set(s.user_id, list);
    }

    let sent = 0;
    let failed = 0;
    let skipped = 0;
    const deadSubIds: string[] = [];
    const doneIds: string[] = [];

    for (const item of queue) {
      const userSubs = subsByUser.get(item.recipient_id) ?? [];
      if (userSubs.length === 0) {
        skipped++;
        doneIds.push(item.id);
        continue;
      }

      const payload = JSON.stringify({
        title: item.title,
        body: item.body ?? "",
        url: item.url || "/app/notifications",
        tag: item.tag || undefined,
        icon: "/icons/app-icon-192x192.png",
        badge: "/icons/app-icon-192x192.png",
      });

      let delivered = false;
      for (const sub of userSubs) {
        try {
          await (webPush as any).sendNotification(
            { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
            payload,
            { TTL: 60 * 60 * 24, urgency: "high" },
          );
          delivered = true;
        } catch (err: any) {
          const status = err?.statusCode;
          if (status === 404 || status === 410) {
            // Subscription is gone (uninstalled / browser reset) — prune it.
            deadSubIds.push(sub.id);
          } else {
            console.error("Web Push failed:", status, err?.message);
          }
        }
      }

      if (delivered) sent++;
      else failed++;
      doneIds.push(item.id);
    }

    if (deadSubIds.length) {
      await supabase.from("push_subscriptions").delete().in("id", deadSubIds);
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
