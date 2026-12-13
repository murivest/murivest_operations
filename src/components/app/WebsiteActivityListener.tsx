// src/components/app/WebsiteActivityListener.tsx
// Murivest · Public-site activity listener
//
// Website subscriptions, direct website inquiries and investor registrations
// live in the public-site database (supabase client2), so internal DB
// triggers cannot fire for them. While an admin-side user (MD, secretariat,
// operations administrator, country office manager) has Murivest open, this
// listener watches that database in realtime and raises a normal Murivest
// notification for the viewer — which then also queues a device push
// (0011) and, for these work-critical events, an email. The scheduled
// receive-website-events bridge covers website inquiries even when nobody
// has the app open (see migration 0013).

import { useEffect, useRef } from "react";

import { useAuth } from "@/lib/auth";
import { supabase } from "@/integrations/supabase/client";
import { supabase as websiteSupabase } from "@/integrations/supabase/client2";

const LISTENER_ROLES = new Set([
  "managing_director",
  "secretariat",
  "operations_administrator",
  "country_office_manager",
]);

type Row = Record<string, unknown>;

function str(row: Row, key: string): string {
  const v = row[key];
  if (v === null || v === undefined) return "";
  return String(v);
}

function bodyFrom(row: Row, keys: string[]): string {
  return keys.map((k) => str(row, k)).filter(Boolean).join(" · ");
}

export function WebsiteActivityListener() {
  const { profile, role } = useAuth();
  const seenRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!profile?.id || !role || !LISTENER_ROLES.has(role)) return;
    const recipientId = profile.id;
    const seen = seenRef.current;

    async function raise(
      dedupeKey: string,
      type: string,
      title: string,
      body: string,
      module: string,
      recordId: string | null,
    ) {
      if (seen.has(dedupeKey)) return;
      seen.add(dedupeKey);
      if (seen.size > 500) seen.clear();

      const { error } = await supabase.from("notifications").insert({
        recipient_id: recipientId,
        type,
        title,
        body,
        module,
        record_id: recordId,
      });
      if (error) return; // in-app row failed — push/email follow from that row

      // Important/admin-relevant events also go to email.
      try {
        await (supabase as any).rpc("queue_email_notification", {
          _recipient_id: recipientId,
          _type: type,
          _title: title,
          _body: body,
          _module: module,
          _record_id: recordId,
        });
      } catch {
        // Email queueing is best-effort; in-app + push already delivered.
      }
    }

    const channel = websiteSupabase
      .channel(`website-activity:${recipientId}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "subscriptions" },
        (payload) => {
          const row = (payload.new ?? {}) as Row;
          void raise(
            `subscription-insert:${str(row, "id")}`,
            "website_subscription",
            "New website subscription",
            bodyFrom(row, ["email", "status"]) || "A new subscription was received.",
            "subscriptions",
            str(row, "id") || null,
          );
        },
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "subscriptions" },
        (payload) => {
          const next = (payload.new ?? {}) as Row;
          const prev = (payload.old ?? {}) as Row;
          if (str(next, "status") === str(prev, "status")) return;
          void raise(
            `subscription-update:${str(next, "id")}:${str(next, "status")}`,
            "website_subscription_updated",
            "Website subscription updated",
            `${bodyFrom(next, ["email"])} — status ${str(prev, "status") || "?"} → ${str(next, "status") || "?"}`,
            "subscriptions",
            str(next, "id") || null,
          );
        },
      )
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "inquiries" },
        (payload) => {
          const row = (payload.new ?? {}) as Row;
          void raise(
            `website-inquiry:${str(row, "id")}`,
            "website_inquiry",
            "New website inquiry received",
            bodyFrom(row, ["name", "email", "phone", "subject"]) || "A new inquiry came in from the website.",
            "website_inquiries",
            str(row, "id") || null,
          );
        },
      )
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "investors" },
        (payload) => {
          const row = (payload.new ?? {}) as Row;
          void raise(
            `investor:${str(row, "id")}`,
            "investor_created",
            "New investor registration",
            bodyFrom(row, ["name", "email", "company", "organization"]) || "A new investor registered.",
            "investors",
            str(row, "id") || null,
          );
        },
      )
      .subscribe();

    return () => {
      void websiteSupabase.removeChannel(channel);
    };
  }, [profile?.id, role]);

  return null;
}
