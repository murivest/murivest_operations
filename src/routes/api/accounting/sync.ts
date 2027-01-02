import { createFileRoute } from "@tanstack/react-router";

import { apiErrorResponse, ApiError, jsonResponse, readJson, requireRequestAuth } from "@/server/request-auth.server";

type SyncBody = { action?: string };

async function insertSystemJournal(
  admin: any,
  userId: string,
  input: {
    date: string;
    description: string;
    reference?: string | null;
    source_type: string;
    source_id: string;
    idempotency_key: string;
    lines: { account_code: string; description: string; debit: number; credit: number; division?: string | null; country?: string | null; property_id?: string | null; employee_id?: string | null; reference?: string | null }[];
  },
): Promise<boolean> {
  const { data: existing } = await admin.from("accounting_journals").select("id").eq("idempotency_key", input.idempotency_key).maybeSingle();
  if (existing?.id) return false;
  if (input.lines.every((l) => l.debit === 0 && l.credit === 0)) return false;
  const { data: journal, error: jErr } = await admin
    .from("accounting_journals")
    .insert({
      jv_no: "",
      journal_date: input.date,
      description: input.description,
      reference: input.reference ?? null,
      status: "draft",
      source_type: input.source_type,
      source_id: input.source_id,
      idempotency_key: input.idempotency_key,
      created_by: userId,
      approved_by: userId,
      approved_at: new Date().toISOString(),
    })
    .select("id")
    .single();
  if (jErr || !journal) {
    if (String(jErr?.code ?? "") === "23505") return false;
    throw new ApiError(400, jErr?.message ?? "Could not create automated journal.");
  }
  const rows = input.lines.map((line, index) => ({
    journal_id: journal.id,
    line_no: index + 1,
    description: line.description,
    account_code: line.account_code,
    division: line.division ?? null,
    country: line.country ?? null,
    property_id: line.property_id ?? null,
    employee_id: line.employee_id ?? null,
    reference: line.reference ?? input.reference ?? null,
    currency: "KES",
    fx_rate: 1,
    debit_txn: Number(line.debit.toFixed(2)),
    credit_txn: Number(line.credit.toFixed(2)),
  }));
  const { error: lErr } = await admin.from("accounting_journal_lines").insert(rows);
  if (lErr) {
    await admin.from("accounting_journals").delete().eq("id", journal.id);
    throw new ApiError(400, lErr.message || "Could not create automated journal lines.");
  }
  await admin
    .from("accounting_journals")
    .update({ status: "posted", posted_by: userId, posted_at: new Date().toISOString() })
    .eq("id", journal.id);
  return true;
}

export const Route = createFileRoute("/api/accounting/sync")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const auth = await requireRequestAuth(request, "accounting.import");
          const body = await readJson<SyncBody>(request).catch(() => ({} as SyncBody));
          const action = body.action || "sync_sanity";
          const admin = auth.admin;

          if (action === "sync_sanity") {
            const { data: properties, error } = await admin
              .from("imported_properties")
              .select("id, project_id, dataset, document_id, document_type, title, slug, country, city, location, asset_class, documents, remote_updated_at")
              .eq("is_active", true)
              .limit(5000);
            if (error) throw new ApiError(500, error.message);
            let linked = 0;
            let registers = 0;
            for (const property of properties ?? []) {
              const externalId = `${property.project_id}:${property.dataset}:${property.document_id}`;
              const { error: linkError } = await admin.from("accounting_external_links").upsert({
                entity_type: "property",
                external_id: externalId,
                local_code: property.slug || property.document_id,
                display_name: property.title,
                metadata: {
                  document_type: property.document_type,
                  country: property.country,
                  city: property.city,
                  location: property.location,
                  asset_class: property.asset_class,
                  documents: property.documents ?? [],
                  remote_updated_at: property.remote_updated_at,
                },
                last_synced_at: new Date().toISOString(),
              }, { onConflict: "entity_type,external_id" });
              if (!linkError) linked += 1;
              const { error: regError } = await admin.from("accounting_registers").upsert({
                register_type: "properties",
                entry_date: new Date().toISOString().slice(0, 10),
                reference: property.slug || property.document_id,
                description: property.title,
                status: "active",
                external_id: externalId,
                sanity_id: property.document_id,
                payload: {
                  project_id: property.project_id,
                  dataset: property.dataset,
                  document_type: property.document_type,
                  country: property.country,
                  city: property.city,
                  location: property.location,
                  asset_class: property.asset_class,
                },
              }, { onConflict: "register_type,external_id" });
              if (!regError) registers += 1;
            }
            await admin.from("accounting_sync_logs").insert({
              source_system: "sanity",
              entity_type: "property",
              action: "sync_sanity_properties",
              status: "success",
              message: `Linked ${linked} Sanity properties; ${registers} property register entries refreshed.`,
              payload: { linked, registers },
              created_by: auth.userId,
            });
            return jsonResponse({ linked, registers, message: `Synced ${linked} Sanity property records without duplicates.` });
          }

          if (action === "run_automation") {
            const created: string[] = [];
            const round2 = (value: number) => Math.round(value * 100) / 100;
            const bankFor = (method: unknown) =>
              method === "mpesa" ? "MV-1005" : method === "cash" ? "MV-1010" : "MV-1001";
            const { data: settingsRow } = await admin
              .from("accounting_settings")
              .select("vat_rate")
              .eq("id", 1)
              .maybeSingle();
            const vatRate = Number(settingsRow?.vat_rate ?? 0.16);
            const { data: deals } = await admin.from("deals").select("id, revenue_source, deal_ref, title").limit(500);
            const dealMap = new Map((deals ?? []).map((d: any) => [d.id, d]));
            const revenueAccount: Record<string, string> = {
              property_sale: "MV-4002",
              lease: "MV-4003",
              tenant_viewing: "MV-4006",
              buyer_viewing: "MV-4006",
              auction_buyer_representation: "MV-4005",
              other_buyer_service: "MV-4090",
            };
            const revenueCode = (deal: any) => revenueAccount[deal?.revenue_source] ?? "MV-4090";

            // 1. Approved/paid commissions -> accrual journal
            const { data: commissions } = await admin
              .from("commission_ledger")
              .select("id, user_id, deal_id, reporting_commission_amount_kes, status, approved_at, created_at, agreement_version")
              .in("status", ["approved", "partially_paid", "paid"])
              .gt("reporting_commission_amount_kes", 0)
              .limit(500);
            for (const c of commissions ?? []) {
              const amount = Number(c.reporting_commission_amount_kes ?? 0);
              const date = String(c.approved_at ?? c.created_at ?? new Date().toISOString()).slice(0, 10);
              const made = await insertSystemJournal(admin, auth.userId, {
                date,
                description: `Commission accrual - ledger ${String(c.id).slice(0, 8)} (${c.agreement_version ?? "agreement"})`,
                reference: `Commission ledger ${c.id}`,
                source_type: "commission_ledger",
                source_id: c.id,
                idempotency_key: `auto:commission_accrual:${c.id}`,
                lines: [
                  { account_code: "MV-6003", description: "Employee transaction commissions", debit: amount, credit: 0, employee_id: c.user_id },
                  { account_code: "MV-2003", description: "Accrued employee commissions", debit: 0, credit: amount, employee_id: c.user_id },
                ],
              });
              if (made) created.push(`commission:${c.id}`);
            }
            // 1b. Recorded/reversed commission payments -> settle accrued commission
            const { data: payments } = await admin
              .from("commission_payments")
              .select("id, user_id, amount, payment_method, payment_reference, paid_at, status, updated_at")
              .gt("amount", 0)
              .limit(500);
            for (const p of payments ?? []) {
              const amount = Number(p.amount ?? 0);
              if (!(amount > 0)) continue;
              if (p.status === "recorded") {
                const date = String(p.paid_at ?? new Date().toISOString()).slice(0, 10);
                const made = await insertSystemJournal(admin, auth.userId, {
                  date,
                  description: `Commission payment - ${p.payment_reference || String(p.id).slice(0, 8)}`,
                  reference: p.payment_reference || `Commission payment ${p.id}`,
                  source_type: "commission_payment",
                  source_id: p.id,
                  idempotency_key: `auto:commission_payment:${p.id}`,
                  lines: [
                    { account_code: "MV-2003", description: "Accrued employee commissions settled", debit: amount, credit: 0, employee_id: p.user_id },
                    { account_code: bankFor(p.payment_method), description: "Commission payment", debit: 0, credit: amount, employee_id: p.user_id },
                  ],
                });
                if (made) created.push(`commission_payment:${p.id}`);
              } else if (p.status === "reversed") {
                const date = String(p.updated_at ?? new Date().toISOString()).slice(0, 10);
                const made = await insertSystemJournal(admin, auth.userId, {
                  date,
                  description: `Commission payment reversal - ${p.payment_reference || String(p.id).slice(0, 8)}`,
                  reference: p.payment_reference || `Commission payment reversal ${p.id}`,
                  source_type: "commission_payment_reversal",
                  source_id: p.id,
                  idempotency_key: `auto:commission_payment_reversal:${p.id}`,
                  lines: [
                    { account_code: bankFor(p.payment_method), description: "Reversal of commission payment", debit: amount, credit: 0, employee_id: p.user_id },
                    { account_code: "MV-2003", description: "Accrued employee commissions reinstated", debit: 0, credit: amount, employee_id: p.user_id },
                  ],
                });
                if (made) created.push(`commission_payment_reversal:${p.id}`);
              }
            }
            // 2. Approved/paid payroll/compensation records -> salary accrual & payment journals
            const { data: comps } = await admin
              .from("compensation_records")
              .select("id, user_id, category, title, amount, currency, status, approved_at, paid_at, payment_reference, created_at")
              .in("status", ["approved", "paid"])
              .gt("amount", 0)
              .limit(500);
            for (const r of comps ?? []) {
              const amount = Number(r.amount ?? 0);
              const category = String(r.category ?? "");
              if (!["fixed_salary", "bonus", "other_compensation"].includes(category)) continue;
              const date = String(r.approved_at ?? r.created_at ?? new Date().toISOString()).slice(0, 10);
              const debitAccount = category === "bonus" ? "MV-6005" : "MV-6002";
              const made = await insertSystemJournal(admin, auth.userId, {
                date,
                description: `Payroll/compensation accrual - ${r.title}`,
                reference: `Compensation record ${r.id}`,
                source_type: "compensation_record",
                source_id: r.id,
                idempotency_key: `auto:payroll:${r.id}`,
                lines: [
                  { account_code: debitAccount, description: r.title, debit: amount, credit: 0, employee_id: r.user_id },
                  { account_code: "MV-2002", description: "Accrued salaries & wages", debit: 0, credit: amount, employee_id: r.user_id },
                ],
              });
              if (made) created.push(`payroll:${r.id}`);
              if (r.status === "paid") {
                const payDate = String(r.paid_at ?? r.approved_at ?? r.created_at ?? new Date().toISOString()).slice(0, 10);
                const paid = await insertSystemJournal(admin, auth.userId, {
                  date: payDate,
                  description: `Payroll payment - ${r.title}`,
                  reference: r.payment_reference || `Compensation payment ${r.id}`,
                  source_type: "compensation_payment",
                  source_id: r.id,
                  idempotency_key: `auto:payroll_payment:${r.id}`,
                  lines: [
                    { account_code: "MV-2002", description: "Accrued salaries & wages settled", debit: amount, credit: 0, employee_id: r.user_id },
                    { account_code: "MV-1001", description: "Payroll payment", debit: 0, credit: amount, employee_id: r.user_id },
                  ],
                });
                if (paid) created.push(`payroll_payment:${r.id}`);
              }
            }
            // 3. Issued revenue invoices -> receivables/revenue/VAT accrual
            const { data: invoices } = await admin
              .from("revenue_invoices")
              .select("id, deal_id, invoice_number, reporting_amount_kes, issued_date, tax_treatment, status")
              .in("status", ["issued", "partially_collected", "paid"])
              .gt("reporting_amount_kes", 0)
              .limit(500);
            for (const inv of invoices ?? []) {
              const total = Number(inv.reporting_amount_kes ?? 0);
              if (!(total > 0)) continue;
              const deal = dealMap.get(inv.deal_id) as any;
              const date = String(inv.issued_date ?? new Date().toISOString()).slice(0, 10);
              const treatment = String(inv.tax_treatment ?? "").toLowerCase();
              const vatApplies = treatment.includes("vat") && !treatment.includes("exempt") && !treatment.includes("zero");
              let net = round2(total);
              let vat = 0;
              let gross = round2(total);
              if (vatApplies) {
                if (treatment.includes("inclusive")) {
                  net = round2(total / (1 + vatRate));
                  vat = round2(total - net);
                  gross = round2(total);
                } else {
                  vat = round2(total * vatRate);
                  net = round2(total);
                  gross = round2(total + vat);
                }
              }
              const invoiceLines = [
                { account_code: "MV-1020", description: `Invoice ${inv.invoice_number} receivable`, debit: gross, credit: 0 },
                { account_code: revenueCode(deal), description: deal?.title ?? `Invoice ${inv.invoice_number}`, debit: 0, credit: net },
                ...(vat > 0
                  ? [{ account_code: "MV-2011", description: `Output VAT on invoice ${inv.invoice_number}`, debit: 0, credit: vat }]
                  : []),
              ];
              const made = await insertSystemJournal(admin, auth.userId, {
                date,
                description: `Invoice ${inv.invoice_number} - ${deal?.deal_ref ?? ""} ${deal?.title ?? ""}`.trim(),
                reference: `Invoice ${inv.invoice_number}`,
                source_type: "revenue_invoice",
                source_id: inv.id,
                idempotency_key: `auto:invoice:${inv.id}`,
                lines: invoiceLines,
              });
              if (made) created.push(`invoice:${inv.id}`);
            }
            // 4. Verified revenue collections -> cash receipt (settles AR when linked to an invoice)
            const { data: collections } = await admin
              .from("revenue_collections")
              .select("id, deal_id, invoice_id, reporting_amount_kes, entry_type, payment_method, received_date, created_at")
              .eq("status", "verified")
              .eq("entry_type", "collection")
              .gt("reporting_amount_kes", 0)
              .limit(500);
            for (const c of collections ?? []) {
              const amount = Number(c.reporting_amount_kes ?? 0);
              const deal = dealMap.get(c.deal_id) as any;
              const date = String(c.received_date ?? c.created_at ?? new Date().toISOString()).slice(0, 10);
              const bank = bankFor(c.payment_method);
              const creditAccount = c.invoice_id ? "MV-1020" : revenueCode(deal);
              const made = await insertSystemJournal(admin, auth.userId, {
                date,
                description: `Verified collection ${c.id.slice(0, 8)} - ${deal?.deal_ref ?? ""} ${deal?.title ?? ""}`.trim(),
                reference: `Revenue collection ${c.id}`,
                source_type: "revenue_collection",
                source_id: c.id,
                idempotency_key: `auto:collection:${c.id}`,
                lines: [
                  { account_code: bank, description: "Bank/M-Pesa receipt", debit: amount, credit: 0 },
                  {
                    account_code: creditAccount,
                    description: c.invoice_id ? "Receivable settled" : deal?.title ?? "Professional fees",
                    debit: 0,
                    credit: amount,
                  },
                ],
              });
              if (made) created.push(`collection:${c.id}`);
            }
            // 5. Operational registers carrying structured double-entry instructions
            //    (expenses, lettings, rent collection, auctions, tax, distributions, other).
            const { data: accountRows } = await admin.from("accounting_accounts").select("code");
            const validAccounts = new Set((accountRows ?? []).map((a: any) => a.code));
            const { data: registerRows } = await admin
              .from("accounting_registers")
              .select("id, register_type, entry_date, reference, description, amount_kes, payload, status")
              .eq("status", "active")
              .limit(1000);
            for (const r of registerRows ?? []) {
              if (r.register_type === "properties") continue;
              const payload = (r.payload ?? {}) as any;
              const debit = String(payload.debit_account_code ?? payload.debit_account ?? "").trim();
              const credit = String(payload.credit_account_code ?? payload.credit_account ?? "").trim();
              const amount = Number(payload.amount_kes ?? r.amount_kes ?? 0);
              if (!debit || !credit || !(amount > 0)) continue;
              if (!validAccounts.has(debit) || !validAccounts.has(credit)) continue;
              const made = await insertSystemJournal(admin, auth.userId, {
                date: String(r.entry_date ?? new Date().toISOString()).slice(0, 10),
                description: `${String(r.register_type).replace(/_/g, " ")} - ${r.description || r.reference || "register entry"}`,
                reference: r.reference ?? `Register ${r.id}`,
                source_type: "accounting_register",
                source_id: r.id,
                idempotency_key: `auto:register:${r.id}`,
                lines: [
                  { account_code: debit, description: r.description || r.register_type, debit: amount, credit: 0 },
                  { account_code: credit, description: r.description || r.register_type, debit: 0, credit: amount },
                ],
              });
              if (made) created.push(`register:${r.id}`);
            }
            await admin.from("accounting_sync_logs").insert({
              source_system: "operations",
              entity_type: "automation",
              action: "run_automation",
              status: "success",
              message: `Generated ${created.length} automated journal(s).`,
              payload: { created },
              created_by: auth.userId,
            });
            return jsonResponse({ created: created.length, keys: created, message: `Automation generated ${created.length} new journal(s).` });
          }

          throw new ApiError(400, "Unknown accounting sync action.");
        } catch (error) {
          return apiErrorResponse(error);
        }
      },
    },
  },
});
