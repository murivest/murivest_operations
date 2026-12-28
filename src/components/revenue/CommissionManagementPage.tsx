import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Download, Printer } from "lucide-react";

import { useAuth } from "@/lib/auth";
import { formatDate, formatDateTime, text } from "@/lib/format";
import { dealRoleLabel, formatKsh, formatPct } from "@/lib/commission";
import { callRpc, newTables, rpcErrorMessage } from "@/lib/queries";
import {
  COMMISSION_STATUS_LABEL,
  PAYMENT_METHOD_LABEL,
  downloadCsv,
  labelize,
  printStatement,
  statusTone,
  tableHtml,
} from "@/lib/revenue";
import { staffLabel, useAdminWorkspace, type LedgerRow, type PaymentRow } from "./hooks";
import {
  Cell,
  DataTable,
  EmptyState,
  Field,
  LoadingState,
  PageHeader,
  Panel,
  Row,
  StatCard,
  StatusBadge,
} from "@/components/app/ui-kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

const SELECT = "h-9 w-full rounded-md border border-input bg-background px-3 text-sm";

export function CommissionManagementPage() {
  const { can, profile } = useAuth();
  const wsQ = useAdminWorkspace();
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState("");
  const [employeeFilter, setEmployeeFilter] = useState("");
  const [search, setSearch] = useState("");
  const [paying, setPaying] = useState<LedgerRow | null>(null);
  const [paymentForm, setPaymentForm] = useState({
    amount: "",
    method: "mpesa",
    reference: "",
    paidAt: new Date().toISOString().slice(0, 16),
    notes: "",
  });
  const [reversing, setReversing] = useState<{ payment: PaymentRow; reason: string } | null>(null);

  const legacyQ = useQuery({
    queryKey: ["legacy-commission-records"],
    enabled: can("commission.manage") || can("commission.view_all") || can("commission.review"),
    queryFn: async () => {
      const { data, error } = await newTables.from("commission_records").select("*").order("created_at", { ascending: false }).limit(100);
      if (error) return [];
      return data as any[];
    },
  });

  const allowed = can("commission.view_all") || can("commission.view") || can("commission.review") || can("commission.approve") || can("commission.manage") || can("commission.pay");
  const canApprove = can("commission.approve");
  const canPay = can("commission.pay");

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["revenue-admin-workspace"] });
    queryClient.invalidateQueries({ queryKey: ["revenue-own-workspace"] });
  };

  const approve = useMutation({
    mutationFn: async ({ id, decision }: { id: string; decision: "approve" | "reject" }) => {
      const { error } = await callRpc("approve_commission_entry", { _ledger_id: id, _decision: decision, _note: null });
      if (error) throw new Error(rpcErrorMessage(error, "Unable to update commission entry."));
    },
    onSuccess: (_d, vars) => {
      toast.success(vars.decision === "approve" ? "Commission approved." : "Commission rejected.");
      invalidate();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Unable to update commission entry."),
  });

  const recordPayment = useMutation({
    mutationFn: async () => {
      if (!paying) throw new Error("No commission entry selected.");
      if (Number(paymentForm.amount) <= 0) throw new Error("Enter a positive payment amount.");
      const { error } = await callRpc("record_commission_payment", {
        _ledger_id: paying.id,
        _amount: Number(paymentForm.amount),
        _method: paymentForm.method,
        _reference: paymentForm.reference.trim() || null,
        _paid_at: paymentForm.paidAt ? new Date(paymentForm.paidAt).toISOString() : new Date().toISOString(),
        _notes: paymentForm.notes.trim() || null,
      });
      if (error) throw new Error(rpcErrorMessage(error, "Unable to record commission payment."));
    },
    onSuccess: () => {
      toast.success("Commission payment recorded.");
      setPaying(null);
      invalidate();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Unable to record payment."),
  });

  const reversePayment = useMutation({
    mutationFn: async () => {
      if (!reversing) throw new Error("No payment selected.");
      if (!reversing.reason.trim()) throw new Error("A reversal reason is required.");
      const { error } = await callRpc("reverse_commission_payment", { _payment_id: reversing.payment.id, _reason: reversing.reason.trim() });
      if (error) throw new Error(rpcErrorMessage(error, "Unable to reverse commission payment."));
    },
    onSuccess: () => {
      toast.success("Commission payment reversed with audit trail.");
      setReversing(null);
      invalidate();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Unable to reverse payment."),
  });

  if (!allowed) return <EmptyState message="Commission management is restricted to authorised finance and management roles." />;
  if (wsQ.isLoading) return <LoadingState label="Loading commission register…" />;
  if (wsQ.isError || !wsQ.data) return <EmptyState message="Unable to load commission register." />;
  const ws = wsQ.data;

  const paidFor = (ledgerId: string) =>
    ws.payments
      .filter((p) => p.commission_ledger_id === ledgerId && p.status !== "reversed")
      .reduce((sum, p) => sum + Number(p.amount ?? 0), 0);

  const rows = ws.ledger.filter((l) => {
    if (statusFilter && l.status !== statusFilter) return false;
    if (employeeFilter && l.user_id !== employeeFilter) return false;
    const needle = search.trim().toLowerCase();
    if (!needle) return true;
    const deal = ws.deals.find((d) => d.id === l.deal_id);
    return `${deal?.deal_ref ?? ""} ${deal?.title ?? ""} ${staffLabel(ws.profiles, l.user_id)} ${l.agreement_version} ${l.status}`.toLowerCase().includes(needle);
  });

  const totals = useMemo(() => {
    const active = ws.ledger.filter((l) => l.status !== "rejected");
    const accrued = active.reduce((s, l) => s + Number(l.reporting_commission_amount_kes ?? 0), 0);
    const approved = ws.ledger
      .filter((l) => ["approved", "partially_paid", "paid"].includes(l.status) && Number(l.reporting_commission_amount_kes) > 0)
      .reduce((s, l) => s + Number(l.reporting_commission_amount_kes ?? 0), 0);
    const paid = ws.payments.filter((p) => p.status !== "reversed").reduce((s, p) => s + Number(p.amount ?? 0), 0);
    const pending = ws.ledger
      .filter((l) => ["eligible", "pending_commission_approval"].includes(l.status) && Number(l.reporting_commission_amount_kes) > 0)
      .reduce((s, l) => s + Number(l.reporting_commission_amount_kes ?? 0), 0);
    return { accrued, approved, paid, outstanding: Math.max(0, approved - paid), pending };
  }, [ws]);

  const exportRows = () =>
    rows.map((l) => {
      const deal = ws.deals.find((d) => d.id === l.deal_id);
      const attribution = ws.attributions.find((a) => a.id === l.attribution_id);
      const collection = ws.collections.find((c) => c.id === l.revenue_collection_id);
      const paid = paidFor(l.id);
      return {
        employee: staffLabel(ws.profiles, l.user_id),
        deal_ref: deal?.deal_ref ?? "",
        contribution_role: attribution ? dealRoleLabel(attribution.role) : "",
        attribution_percentage: attribution?.share ?? "",
        attributed_revenue_kes: l.reporting_attributed_revenue_kes,
        commission_basis: l.commission_basis ?? "",
        commission_base_kes: l.commission_base_kes ?? l.reporting_attributed_revenue_kes,
        career_level: ws.compensation.find((c) => c.id === l.compensation_id)?.career_levels?.name ?? "",
        commission_rate: l.commission_rate,
        calculated_commission_kes: l.reporting_commission_amount_kes,
        approved_amount: ["approved", "partially_paid", "paid"].includes(l.status) ? l.reporting_commission_amount_kes : "",
        paid_amount: paid,
        outstanding: Math.max(0, Number(l.reporting_commission_amount_kes) - paid),
        collection_reference: collection?.payment_reference ?? "",
        agreement_version: l.agreement_version,
        status: l.status,
        approval_date: l.approved_at,
        payment_date: ws.payments.filter((p) => p.commission_ledger_id === l.id && p.status !== "reversed").map((p) => p.paid_at).sort().at(-1) ?? "",
      };
    });

  const print = () => {
    const data = exportRows();
    const headers = data.length ? Object.keys(data[0] ?? {}) : [];
    printStatement(
      "Murivest — Commission Management Statement",
      `Generated ${formatDateTime(new Date().toISOString())}. Filters: status ${statusFilter || "all"}, employee ${employeeFilter ? staffLabel(ws.profiles, employeeFilter) : "all"}.`,
      tableHtml(headers, data.map((r) => headers.map((h) => (r as Record<string, unknown>)[h]))),
    );
  };

  const ledgerStatuses = Array.from(new Set(ws.ledger.map((l) => l.status))).sort();

  return (
    <div className="space-y-5">
      <PageHeader
        title="Commission Management"
        description="Review immutable commission snapshots, approve or reject, record partial or full payments with references, reverse payments with audit, and export statements. Associate Capital Analyst commission is calculated on the collected Murivest fee; other grades follow their approved agreement basis."
        actions={
          <>
            <Button size="sm" variant="outline" onClick={() => downloadCsv("murivest-commissions.csv", exportRows())}>
              <Download className="size-4" /> Export CSV
            </Button>
            <Button size="sm" variant="outline" onClick={print}>
              <Printer className="size-4" /> Statement PDF / Print
            </Button>
          </>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <StatCard label="Commission accrued" value={formatKsh(totals.accrued)} tone="gold" />
        <StatCard label="Pending approval" value={formatKsh(totals.pending)} tone="warning" />
        <StatCard label="Approved commission" value={formatKsh(totals.approved)} tone="success" />
        <StatCard label="Commission paid" value={formatKsh(totals.paid)} tone="info" />
        <StatCard label="Outstanding liability" value={formatKsh(totals.outstanding)} tone={totals.outstanding > 0 ? "destructive" : "default"} />
      </div>

      <Panel title="Filters">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Search">
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Deal, employee, agreement…" />
          </Field>
          <Field label="Employee">
            <select className={SELECT} value={employeeFilter} onChange={(e) => setEmployeeFilter(e.target.value)}>
              <option value="">All employees</option>
              {ws.profiles.map((p) => <option key={p.id} value={p.id}>{p.full_name || p.email}</option>)}
            </select>
          </Field>
          <Field label="Status">
            <select className={SELECT} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="">All statuses</option>
              {ledgerStatuses.map((s) => <option key={s} value={s}>{COMMISSION_STATUS_LABEL[s] ?? labelize(s)}</option>)}
            </select>
          </Field>
        </div>
      </Panel>

      <Panel title="Commission register" description="Approval and payment are separate permissions. An employee cannot approve their own commission.">
        {rows.length === 0 ? <EmptyState message="No commission ledger entries match." hint="Entries are generated when a verified collection is matched to an approved attribution schedule." /> : (
          <DataTable columns={["Employee", "Deal / role", "Attributed revenue (targets)", "Commission base", "Rate / agreement", "Commission", "Paid", "Outstanding", "Collection ref", "Status", "Actions"]}>
            {rows.map((l) => {
              const deal = ws.deals.find((d) => d.id === l.deal_id);
              const attribution = ws.attributions.find((a) => a.id === l.attribution_id);
              const collection = ws.collections.find((c) => c.id === l.revenue_collection_id);
              const comp = ws.compensation.find((c) => c.id === l.compensation_id);
              const paid = paidFor(l.id);
              const remaining = Math.max(0, Number(l.reporting_commission_amount_kes) - paid);
              const isOwn = l.user_id === profile?.id;
              return (
                <Row key={l.id}>
                  <Cell>
                    <p className="font-medium">{staffLabel(ws.profiles, l.user_id)}</p>
                    <p className="text-xs text-muted-foreground">{comp?.career_levels?.name ?? "Career level snapshot"}</p>
                  </Cell>
                  <Cell muted>
                    <p>{deal?.deal_ref ?? l.deal_id.slice(0, 8)}</p>
                    <p className="text-xs">{attribution ? dealRoleLabel(attribution.role) : l.entry_type} · {attribution ? formatPct(Number(attribution.share)) : ""}</p>
                  </Cell>
                  <Cell className="tabular-nums">{formatKsh(Number(l.reporting_attributed_revenue_kes))}</Cell>
                  <Cell>
                    <p className="tabular-nums">{formatKsh(Number(l.commission_base_kes ?? l.reporting_attributed_revenue_kes))}</p>
                    <p className="text-xs text-muted-foreground">{labelize(l.commission_basis ?? "attributed_collected_revenue")}</p>
                  </Cell>
                  <Cell muted>
                    <p>{formatPct(Number(l.commission_rate))} · {l.agreement_version}</p>
                    <p className="text-xs">{collection?.payment_reference ? `Collection ${collection.payment_reference}` : `Collection ${l.revenue_collection_id.slice(0, 8)}`}</p>
                  </Cell>
                  <Cell className="tabular-nums">{formatKsh(Number(l.reporting_commission_amount_kes))}</Cell>
                  <Cell className="tabular-nums">{formatKsh(paid)}</Cell>
                  <Cell className="tabular-nums">{formatKsh(remaining)}</Cell>
                  <Cell muted>{collection ? `${collection.entry_type} · ${paymentMethod(collection.payment_method)}` : "—"}</Cell>
                  <Cell>
                    <StatusBadge tone={statusTone(l.status)}>{COMMISSION_STATUS_LABEL[l.status] ?? labelize(l.status)}</StatusBadge>
                    {l.approved_at ? <p className="mt-1 text-[11px] text-muted-foreground">Approved {formatDate(l.approved_at)}</p> : null}
                  </Cell>
                  <Cell>
                    <div className="flex flex-wrap gap-1">
                      {canApprove && ["eligible", "pending_commission_approval"].includes(l.status) && Number(l.reporting_commission_amount_kes) > 0 ? (
                        <>
                          <Button size="sm" disabled={isOwn || approve.isPending} title={isOwn ? "You cannot approve your own commission" : undefined} onClick={() => approve.mutate({ id: l.id, decision: "approve" })}>Approve</Button>
                          <Button size="sm" variant="ghost" disabled={isOwn || approve.isPending} onClick={() => approve.mutate({ id: l.id, decision: "reject" })}>Reject</Button>
                        </>
                      ) : null}
                      {canPay && ["approved", "partially_paid"].includes(l.status) && remaining > 0.005 ? (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setPaying(l);
                            setPaymentForm({
                              amount: String(remaining),
                              method: "mpesa",
                              reference: "",
                              paidAt: new Date().toISOString().slice(0, 16),
                              notes: "",
                            });
                          }}
                        >
                          Record payment
                        </Button>
                      ) : null}
                    </div>
                  </Cell>
                </Row>
              );
            })}
          </DataTable>
        )}
      </Panel>

      <Panel title="Commission payment history" description="Partial payments are supported. Reversals retain history and update the ledger status.">
        {ws.payments.length === 0 ? <EmptyState message="No commission payments recorded yet." /> : (
          <DataTable columns={["Employee", "Deal", "Amount", "Method", "Reference", "Paid at", "Status", "Notes", "Actions"]}>
            {ws.payments.map((p) => {
              const l = ws.ledger.find((x) => x.id === p.commission_ledger_id);
              const deal = ws.deals.find((d) => d.id === l?.deal_id);
              return (
                <Row key={p.id}>
                  <Cell>{staffLabel(ws.profiles, p.user_id)}</Cell>
                  <Cell muted>{deal?.deal_ref ?? "—"}</Cell>
                  <Cell className="tabular-nums">{formatKsh(Number(p.amount))}</Cell>
                  <Cell muted>{PAYMENT_METHOD_LABEL[p.payment_method] ?? labelize(p.payment_method)}</Cell>
                  <Cell muted>{text(p.payment_reference)}</Cell>
                  <Cell muted>{formatDateTime(p.paid_at)}</Cell>
                  <Cell><StatusBadge tone={statusTone(p.status)}>{labelize(p.status)}</StatusBadge></Cell>
                  <Cell muted>{text(p.notes)}</Cell>
                  <Cell>
                    {canPay || can("commission.manage") ? (
                      p.status !== "reversed" ? <Button size="sm" variant="ghost" onClick={() => setReversing({ payment: p, reason: "" })}>Reverse</Button> : null
                    ) : null}
                  </Cell>
                </Row>
              );
            })}
          </DataTable>
        )}
      </Panel>

      {(legacyQ.data?.length ?? 0) > 0 ? (
        <Panel title="Legacy commission records (preserved)" description="Earlier commission_records rows remain available for historical reference.">
          <DataTable columns={["Employee", "Transaction", "Agreement", "Amount", "Status", "Created"]}>
            {(legacyQ.data ?? []).map((r) => (
              <Row key={r.id}>
                <Cell muted>{staffLabel(ws.profiles, r.user_id)}</Cell>
                <Cell muted>{text(r.transaction_reference)}</Cell>
                <Cell muted>{r.agreement_version}</Cell>
                <Cell muted>{r.calculated_amount != null ? formatKsh(Number(r.calculated_amount)) : "—"}</Cell>
                <Cell muted>{labelize(r.status)}</Cell>
                <Cell muted>{formatDateTime(r.created_at)}</Cell>
              </Row>
            ))}
          </DataTable>
        </Panel>
      ) : null}

      <Dialog open={!!paying} onOpenChange={(o) => !o && setPaying(null)}>
        <DialogContent className="sm:max-w-md">
          {paying ? (
            <>
              <DialogHeader>
                <DialogTitle>Record commission payment</DialogTitle>
                <DialogDescription>
                  {staffLabel(ws.profiles, paying.user_id)} · {formatKsh(Number(paying.reporting_commission_amount_kes))} approved · paid so far {formatKsh(paidFor(paying.id))}.
                </DialogDescription>
              </DialogHeader>
              <div className="grid gap-3">
                <Field label="Amount">
                  <Input type="number" min="0" step="0.01" value={paymentForm.amount} onChange={(e) => setPaymentForm({ ...paymentForm, amount: e.target.value })} />
                </Field>
                <Field label="Payment method">
                  <select className={SELECT} value={paymentForm.method} onChange={(e) => setPaymentForm({ ...paymentForm, method: e.target.value })}>
                    {Object.entries(PAYMENT_METHOD_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </Field>
                <Field label="Payment reference">
                  <Input value={paymentForm.reference} onChange={(e) => setPaymentForm({ ...paymentForm, reference: e.target.value })} placeholder="M-Pesa code / bank reference" />
                </Field>
                <Field label="Paid at">
                  <Input type="datetime-local" value={paymentForm.paidAt} onChange={(e) => setPaymentForm({ ...paymentForm, paidAt: e.target.value })} />
                </Field>
                <Field label="Notes">
                  <Textarea rows={2} value={paymentForm.notes} onChange={(e) => setPaymentForm({ ...paymentForm, notes: e.target.value })} />
                </Field>
              </div>
              <DialogFooter>
                <Button variant="outline" onClick={() => setPaying(null)}>Cancel</Button>
                <Button onClick={() => recordPayment.mutate()} disabled={recordPayment.isPending}>Record payment</Button>
              </DialogFooter>
            </>
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog open={!!reversing} onOpenChange={(o) => !o && setReversing(null)}>
        <DialogContent className="sm:max-w-md">
          {reversing ? (
            <>
              <DialogHeader>
                <DialogTitle>Reverse commission payment</DialogTitle>
                <DialogDescription>Reversing {formatKsh(Number(reversing.payment.amount))} keeps the original payment record and restores the amount to outstanding commission.</DialogDescription>
              </DialogHeader>
              <Field label="Reason *">
                <Textarea rows={3} value={reversing.reason} onChange={(e) => setReversing({ ...reversing, reason: e.target.value })} />
              </Field>
              <DialogFooter>
                <Button variant="outline" onClick={() => setReversing(null)}>Cancel</Button>
                <Button variant="destructive" onClick={() => reversePayment.mutate()} disabled={reversePayment.isPending}>Reverse payment</Button>
              </DialogFooter>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function paymentMethod(value: string) {
  return PAYMENT_METHOD_LABEL[value] ?? labelize(value);
}
