import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Plus } from "lucide-react";

import { useAuth } from "@/lib/auth";
import { formatDate, formatDateTime, text } from "@/lib/format";
import { formatKsh } from "@/lib/commission";
import { callRpc, newTables, rpcErrorMessage } from "@/lib/queries";
import { PAYMENT_METHOD_LABEL, PAYMENT_TERM_LABEL, labelize, statusTone } from "@/lib/revenue";
import { useAdminWorkspace } from "./hooks";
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

export function RevenueCollectionsPage() {
  const { can, profile } = useAuth();
  const canVerify = can("revenue.verify") || can("revenue.manage");
  const canView = canVerify || can("revenue.view_all") || can("commission.view_all");
  const wsQ = useAdminWorkspace();
  const [invoiceOpen, setInvoiceOpen] = useState(false);
  const [collectionOpen, setCollectionOpen] = useState(false);
  const [reverseTarget, setReverseTarget] = useState<{ id: string; reason: string } | null>(null);
  const [dealFilter, setDealFilter] = useState("");

  const [invoiceForm, setInvoiceForm] = useState({
    dealId: "",
    invoiceNumber: "",
    amount: "",
    currency: "KES",
    exchangeRate: "1",
    issuedDate: new Date().toISOString().slice(0, 10),
    dueDate: "",
    taxTreatment: "VAT as applicable",
    documentPath: "",
    notes: "",
  });
  const [collectionForm, setCollectionForm] = useState({
    dealId: "",
    invoiceId: "",
    amount: "",
    currency: "KES",
    exchangeRate: "1",
    entryType: "collection",
    paymentMethod: "bank_transfer",
    paymentReference: "",
    receivedDate: new Date().toISOString().slice(0, 10),
    proofPath: "",
    notes: "",
  });

  const queryClient = useQueryClient();
  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["revenue-admin-workspace"] });
    queryClient.invalidateQueries({ queryKey: ["revenue-own-workspace"] });
  };

  const createInvoice = useMutation({
    mutationFn: async () => {
      if (!invoiceForm.dealId) throw new Error("Select a deal.");
      if (!invoiceForm.invoiceNumber.trim()) throw new Error("Invoice number is required.");
      if (Number(invoiceForm.amount) <= 0) throw new Error("Invoice amount must be positive.");
      const { error } = await newTables.from("revenue_invoices").insert({
        deal_id: invoiceForm.dealId,
        invoice_number: invoiceForm.invoiceNumber.trim(),
        amount: Number(invoiceForm.amount),
        currency: invoiceForm.currency.trim().toUpperCase() || "KES",
        exchange_rate: Number(invoiceForm.exchangeRate) || 1,
        issued_date: invoiceForm.issuedDate,
        due_date: invoiceForm.dueDate || null,
        tax_treatment: invoiceForm.taxTreatment.trim() || null,
        document_path: invoiceForm.documentPath.trim() || null,
        notes: invoiceForm.notes.trim() || null,
        created_by: profile?.id ?? null,
        status: "issued",
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Invoice recorded.");
      setInvoiceOpen(false);
      setInvoiceForm({ ...invoiceForm, invoiceNumber: "", amount: "", documentPath: "", notes: "" });
      invalidate();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Unable to record invoice."),
  });

  const createCollection = useMutation({
    mutationFn: async () => {
      if (!collectionForm.dealId) throw new Error("Select a deal.");
      if (Number(collectionForm.amount) <= 0) throw new Error("Collection amount must be positive.");
      if (Number(collectionForm.exchangeRate) <= 0) throw new Error("Exchange rate must be positive.");
      const { error } = await newTables.from("revenue_collections").insert({
        deal_id: collectionForm.dealId,
        invoice_id: collectionForm.invoiceId || null,
        amount: Number(collectionForm.amount),
        currency: collectionForm.currency.trim().toUpperCase() || "KES",
        exchange_rate: Number(collectionForm.exchangeRate) || 1,
        entry_type: collectionForm.entryType,
        payment_method: collectionForm.paymentMethod,
        payment_reference: collectionForm.paymentReference.trim() || null,
        received_date: collectionForm.receivedDate,
        proof_path: collectionForm.proofPath.trim() || null,
        notes: collectionForm.notes.trim() || null,
        status: "pending_verification",
        created_by: profile?.id ?? null,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Collection recorded as pending finance verification.");
      setCollectionOpen(false);
      setCollectionForm({ ...collectionForm, amount: "", paymentReference: "", proofPath: "", notes: "" });
      invalidate();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Unable to record collection."),
  });

  const verify = useMutation({
    mutationFn: async ({ id, decision }: { id: string; decision: "verify" | "dispute" }) => {
      const { error } = await callRpc("verify_revenue_collection", {
        _collection_id: id,
        _decision: decision,
        _note: decision === "verify" ? "Verified by finance" : "Disputed by finance",
      });
      if (error) throw new Error(rpcErrorMessage(error, "Unable to verify collection."));
    },
    onSuccess: (_d, vars) => {
      toast.success(vars.decision === "verify" ? "Collection verified. Commission snapshots generated." : "Collection marked disputed.");
      invalidate();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Unable to verify collection."),
  });

  const reverse = useMutation({
    mutationFn: async () => {
      if (!reverseTarget) throw new Error("No collection selected.");
      if (!reverseTarget.reason.trim()) throw new Error("Reversal reason is required.");
      const { error } = await callRpc("reverse_revenue_collection", {
        _collection_id: reverseTarget.id,
        _reason: reverseTarget.reason.trim(),
      });
      if (error) throw new Error(rpcErrorMessage(error, "Unable to reverse collection."));
    },
    onSuccess: () => {
      toast.success("Collection reversed with a new auditable reversal entry and commission adjustment.");
      setReverseTarget(null);
      invalidate();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Unable to reverse collection."),
  });

  if (!canView) return <EmptyState message="Revenue collection and reconciliation are restricted to finance and authorised management." />;
  if (wsQ.isLoading) return <LoadingState label="Loading invoices and collections…" />;
  if (wsQ.isError || !wsQ.data) return <EmptyState message="Unable to load revenue collection." />;
  const ws = wsQ.data;

  const deals = ws.deals.filter((d) => !dealFilter || d.id === dealFilter);
  const invoices = ws.invoices.filter((i) => !dealFilter || i.deal_id === dealFilter);
  const collections = ws.collections.filter((c) => !dealFilter || c.deal_id === dealFilter);
  const pending = collections.filter((c) => c.status === "pending_verification");
  const verifiedCollections = collections.filter((c) => c.status === "verified");
  const netCollected = verifiedCollections.reduce(
    (sum, c) => sum + Number(c.reporting_amount_kes ?? 0) * (["refund", "reversal"].includes(c.entry_type) ? -1 : 1),
    0,
  );
  const invoiced = invoices.filter((i) => i.status !== "void").reduce((sum, i) => sum + Number(i.reporting_amount_kes ?? 0), 0);
  const pendingValue = pending.reduce((sum, c) => sum + Number(c.reporting_amount_kes ?? 0), 0);

  const invoiceDeals = ws.deals.filter((d) => !d.cancelled_at);
  const collectionInvoices = ws.invoices.filter((i) => i.deal_id === collectionForm.dealId && i.status !== "void");

  return (
    <div className="space-y-5">
      <PageHeader
        title="Revenue Collection & Reconciliation"
        description="Create invoices, record partial or full payments (bank, M-Pesa, cash), attach proof references, verify collections and reverse with an audited adjustment."
        actions={
          canVerify ? (
            <>
              <Button size="sm" variant="outline" onClick={() => setInvoiceOpen(true)}><Plus className="size-4" /> Create invoice</Button>
              <Button size="sm" onClick={() => setCollectionOpen(true)}><Plus className="size-4" /> Record collection</Button>
            </>
          ) : undefined
        }
      />

      <Panel title="Reconciliation overview">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <Field label="Filter deal" className="sm:col-span-2 lg:col-span-1">
            <select className={SELECT} value={dealFilter} onChange={(e) => setDealFilter(e.target.value)}>
              <option value="">All deals</option>
              {ws.deals.map((d) => <option key={d.id} value={d.id}>{d.deal_ref} — {d.title}</option>)}
            </select>
          </Field>
          <StatCard label="Invoiced revenue" value={formatKsh(invoiced)} tone="info" />
          <StatCard label="Verified collected (net)" value={formatKsh(netCollected)} tone="success" />
          <StatCard label="Outstanding receivables" value={formatKsh(Math.max(0, invoiced - netCollected))} tone={invoiced - netCollected > 0 ? "warning" : "default"} />
          <StatCard label="Pending verification" value={formatKsh(pendingValue)} hint={`${pending.length} receipt(s)`} tone={pending.length ? "warning" : "default"} />
        </div>
      </Panel>

      <Panel title="Invoices">
        {invoices.length === 0 ? <EmptyState message="No invoices recorded yet." /> : (
          <DataTable columns={["Invoice", "Deal", "Issued / due", "Amount", "Currency / rate", "Reporting (KES)", "Status", "Document"]}>
            {invoices.map((inv) => {
              const deal = ws.deals.find((d) => d.id === inv.deal_id);
              const net = verifiedCollections
                .filter((c) => c.invoice_id === inv.id)
                .reduce((s, c) => s + Number(c.reporting_amount_kes) * (["refund", "reversal"].includes(c.entry_type) ? -1 : 1), 0);
              return (
                <Row key={inv.id}>
                  <Cell>{inv.invoice_number}</Cell>
                  <Cell muted>{deal?.deal_ref ?? inv.deal_id.slice(0, 8)}<p className="text-xs">{deal?.title}</p></Cell>
                  <Cell muted>{formatDate(inv.issued_date)}{inv.due_date ? ` → ${formatDate(inv.due_date)}` : ""}</Cell>
                  <Cell className="tabular-nums">{Number(inv.amount).toLocaleString()} {inv.currency}</Cell>
                  <Cell muted>{Number(inv.exchange_rate).toFixed(4)}</Cell>
                  <Cell className="tabular-nums">{formatKsh(Number(inv.reporting_amount_kes))}<p className="text-xs text-muted-foreground">Net received: {formatKsh(net)}</p></Cell>
                  <Cell><StatusBadge tone={statusTone(inv.status)}>{labelize(inv.status)}</StatusBadge></Cell>
                  <Cell muted>{text(inv.document_path)}</Cell>
                </Row>
              );
            })}
          </DataTable>
        )}
      </Panel>

      <Panel title="Collection history" description="Only verified collections are recognised for commission purposes. Partial collections recognise only the collected portion.">
        {collections.length === 0 ? <EmptyState message="No collections recorded yet." /> : (
          <DataTable columns={["Date", "Deal / invoice", "Type", "Method / reference", "Amount", "FX / reporting (KES)", "Status", "Proof", "Actions"]}>
            {collections.map((c) => {
              const deal = ws.deals.find((d) => d.id === c.deal_id);
              const inv = ws.invoices.find((i) => i.id === c.invoice_id);
              return (
                <Row key={c.id}>
                  <Cell muted>{formatDate(c.received_date)}</Cell>
                  <Cell muted>
                    <p>{deal?.deal_ref ?? c.deal_id.slice(0, 8)}</p>
                    <p className="text-xs">{inv?.invoice_number ?? "Unallocated receipt"}</p>
                  </Cell>
                  <Cell muted>{PAYMENT_TERM_LABEL[c.entry_type] ?? labelize(c.entry_type)}</Cell>
                  <Cell muted>{PAYMENT_METHOD_LABEL[c.payment_method] ?? labelize(c.payment_method)} · {text(c.payment_reference)}</Cell>
                  <Cell className="tabular-nums">{Number(c.amount).toLocaleString()} {c.currency}</Cell>
                  <Cell className="tabular-nums">{Number(c.exchange_rate).toFixed(4)} · {formatKsh(Number(c.reporting_amount_kes))}</Cell>
                  <Cell>
                    <StatusBadge tone={statusTone(c.status)}>{labelize(c.status)}</StatusBadge>
                    {c.verified_at ? <p className="mt-1 text-[11px] text-muted-foreground">{formatDateTime(c.verified_at)}</p> : null}
                  </Cell>
                  <Cell muted>{text(c.proof_path)}</Cell>
                  <Cell>
                    {canVerify ? (
                      <div className="flex flex-wrap gap-1">
                        {c.status === "pending_verification" ? (
                          <>
                            <Button size="sm" disabled={verify.isPending} onClick={() => verify.mutate({ id: c.id, decision: "verify" })}>Verify</Button>
                            <Button size="sm" variant="ghost" disabled={verify.isPending} onClick={() => verify.mutate({ id: c.id, decision: "dispute" })}>Dispute</Button>
                          </>
                        ) : null}
                        {c.status === "verified" && c.entry_type === "collection" ? (
                          <Button size="sm" variant="outline" onClick={() => setReverseTarget({ id: c.id, reason: "" })}>Reverse / refund</Button>
                        ) : null}
                      </div>
                    ) : null}
                  </Cell>
                </Row>
              );
            })}
          </DataTable>
        )}
      </Panel>

      {/* Invoice dialog */}
      <Dialog open={invoiceOpen} onOpenChange={setInvoiceOpen}>
        <DialogContent className="max-h-[88vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Create invoice record</DialogTitle>
            <DialogDescription>An invoice records contracted revenue; it does not create commission until payment is collected and verified.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Deal" className="sm:col-span-2">
              <select className={SELECT} value={invoiceForm.dealId} onChange={(e) => setInvoiceForm({ ...invoiceForm, dealId: e.target.value })}>
                <option value="">Select deal</option>
                {invoiceDeals.map((d) => <option key={d.id} value={d.id}>{d.deal_ref} — {d.title}</option>)}
              </select>
            </Field>
            <Field label="Invoice number *">
              <Input value={invoiceForm.invoiceNumber} onChange={(e) => setInvoiceForm({ ...invoiceForm, invoiceNumber: e.target.value })} placeholder="INV-2026-001" />
            </Field>
            <Field label="Amount *">
              <Input type="number" min="0" step="0.01" value={invoiceForm.amount} onChange={(e) => setInvoiceForm({ ...invoiceForm, amount: e.target.value })} />
            </Field>
            <Field label="Currency">
              <Input value={invoiceForm.currency} onChange={(e) => setInvoiceForm({ ...invoiceForm, currency: e.target.value })} />
            </Field>
            <Field label="Exchange rate to KES">
              <Input type="number" min="0.0001" step="0.0001" value={invoiceForm.exchangeRate} onChange={(e) => setInvoiceForm({ ...invoiceForm, exchangeRate: e.target.value })} />
            </Field>
            <Field label="Issued date">
              <Input type="date" value={invoiceForm.issuedDate} onChange={(e) => setInvoiceForm({ ...invoiceForm, issuedDate: e.target.value })} />
            </Field>
            <Field label="Due date">
              <Input type="date" value={invoiceForm.dueDate} onChange={(e) => setInvoiceForm({ ...invoiceForm, dueDate: e.target.value })} />
            </Field>
            <Field label="Tax treatment" className="sm:col-span-2">
              <Input value={invoiceForm.taxTreatment} onChange={(e) => setInvoiceForm({ ...invoiceForm, taxTreatment: e.target.value })} />
            </Field>
            <Field label="Document reference/path" className="sm:col-span-2">
              <Input value={invoiceForm.documentPath} onChange={(e) => setInvoiceForm({ ...invoiceForm, documentPath: e.target.value })} placeholder="MURIVEST_MASTER path" />
            </Field>
            <Field label="Notes" className="sm:col-span-2">
              <Textarea rows={2} value={invoiceForm.notes} onChange={(e) => setInvoiceForm({ ...invoiceForm, notes: e.target.value })} />
            </Field>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setInvoiceOpen(false)}>Cancel</Button>
            <Button onClick={() => createInvoice.mutate()} disabled={createInvoice.isPending}>Create invoice</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Collection dialog */}
      <Dialog open={collectionOpen} onOpenChange={setCollectionOpen}>
        <DialogContent className="max-h-[88vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Record collection / payment</DialogTitle>
            <DialogDescription>Record partial or full receipt; finance verification is required before commission is generated.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Deal" className="sm:col-span-2">
              <select className={SELECT} value={collectionForm.dealId} onChange={(e) => setCollectionForm({ ...collectionForm, dealId: e.target.value, invoiceId: "" })}>
                <option value="">Select deal</option>
                {invoiceDeals.map((d) => <option key={d.id} value={d.id}>{d.deal_ref} — {d.title}</option>)}
              </select>
            </Field>
            <Field label="Reconcile against invoice">
              <select className={SELECT} value={collectionForm.invoiceId} onChange={(e) => setCollectionForm({ ...collectionForm, invoiceId: e.target.value })}>
                <option value="">Unallocated / no invoice</option>
                {collectionInvoices.map((i) => <option key={i.id} value={i.id}>{i.invoice_number} — {i.amount} {i.currency}</option>)}
              </select>
            </Field>
            <Field label="Entry type">
              <select className={SELECT} value={collectionForm.entryType} onChange={(e) => setCollectionForm({ ...collectionForm, entryType: e.target.value })}>
                <option value="collection">Collection / payment</option>
                <option value="refund">Refund</option>
                <option value="reversal">Reversal</option>
              </select>
            </Field>
            <Field label="Amount *">
              <Input type="number" min="0" step="0.01" value={collectionForm.amount} onChange={(e) => setCollectionForm({ ...collectionForm, amount: e.target.value })} />
            </Field>
            <Field label="Currency">
              <Input value={collectionForm.currency} onChange={(e) => setCollectionForm({ ...collectionForm, currency: e.target.value })} />
            </Field>
            <Field label="Exchange rate to KES">
              <Input type="number" min="0.0001" step="0.0001" value={collectionForm.exchangeRate} onChange={(e) => setCollectionForm({ ...collectionForm, exchangeRate: e.target.value })} />
            </Field>
            <Field label="Payment method">
              <select className={SELECT} value={collectionForm.paymentMethod} onChange={(e) => setCollectionForm({ ...collectionForm, paymentMethod: e.target.value })}>
                {Object.entries(PAYMENT_METHOD_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </Field>
            <Field label="Transaction reference">
              <Input value={collectionForm.paymentReference} onChange={(e) => setCollectionForm({ ...collectionForm, paymentReference: e.target.value })} placeholder="Bank / M-Pesa reference" />
            </Field>
            <Field label="Received date">
              <Input type="date" value={collectionForm.receivedDate} onChange={(e) => setCollectionForm({ ...collectionForm, receivedDate: e.target.value })} />
            </Field>
            <Field label="Proof of payment reference/path" className="sm:col-span-2">
              <Input value={collectionForm.proofPath} onChange={(e) => setCollectionForm({ ...collectionForm, proofPath: e.target.value })} placeholder="MURIVEST_MASTER path to receipt" />
            </Field>
            <Field label="Notes" className="sm:col-span-2">
              <Textarea rows={2} value={collectionForm.notes} onChange={(e) => setCollectionForm({ ...collectionForm, notes: e.target.value })} />
            </Field>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCollectionOpen(false)}>Cancel</Button>
            <Button onClick={() => createCollection.mutate()} disabled={createCollection.isPending}>Record collection</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Reverse dialog */}
      <Dialog open={!!reverseTarget} onOpenChange={(o) => !o && setReverseTarget(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Reverse / refund verified collection</DialogTitle>
            <DialogDescription>This creates an auditable reversal entry and negative commission adjustment; the original receipt is never deleted or overwritten.</DialogDescription>
          </DialogHeader>
          <Field label="Reason *">
            <Textarea rows={3} value={reverseTarget?.reason ?? ""} onChange={(e) => reverseTarget && setReverseTarget({ ...reverseTarget, reason: e.target.value })} />
          </Field>
          <DialogFooter>
            <Button variant="outline" onClick={() => setReverseTarget(null)}>Cancel</Button>
            <Button variant="destructive" onClick={() => reverse.mutate()} disabled={reverse.isPending}>Record reversal</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
