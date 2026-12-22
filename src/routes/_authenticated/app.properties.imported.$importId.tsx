import { useQuery } from "@tanstack/react-query";
import { Link, createFileRoute, useParams } from "@tanstack/react-router";

import { apiRequest } from "@/lib/server-api";
import { formatDateTime, formatMoney, formatNumber, text } from "@/lib/format";
import { propertySearch } from "@/lib/property-search";
import { DetailItem, EmptyState, LoadingState, PageHeader, Panel, StatusBadge, statusTone } from "@/components/app/ui-kit";
import { Button } from "@/components/ui/button";
import type { ImportedProperty, PortableTextBlock } from "@/sanity/schemaTypes/portfolio-types";

export const Route = createFileRoute("/_authenticated/app/properties/imported/$importId")({
  component: ImportedPropertyPage,
});

function ImportedPropertyPage() {
  const { importId } = useParams({ from: "/_authenticated/app/properties/imported/$importId" });
  const { data, isLoading, isError, error } = useQuery({
    queryKey: ["imported-property", importId],
    queryFn: () => apiRequest<{ property: ImportedProperty | null }>(`/api/properties/imported/?id=${encodeURIComponent(importId)}`),
  });

  if (isLoading) return <LoadingState label="Loading listing details…" />;
  if (isError) return <EmptyState message="Could not load this listing." hint={error instanceof Error ? error.message : "Try again."} />;
  const property = data?.property;
  if (!property) return <EmptyState message="Listing not found." hint="It may have been removed at the source or deactivated by the latest import." />;

  const primaryImage = property.images[0];
  const description = property.description ?? property.investment_rationale;
  const attribution: any = property.attribution;
  const linkedOpportunity = stringValue(attribution.linked_opportunity);
  const sellingParty = stringValue(attribution.selling_party);
  const auctionHouse = stringValue(attribution.auction_house);
  const viewingDetails = stringValue(attribution.viewing_details);
  const publicUrl = property.public_detail_url || property.auction_url;

  return (
    <div className="space-y-5">
      <Link to="/app/properties" search={propertySearch("portfolio")} className="text-xs text-muted-foreground hover:underline">← Back to property portfolio</Link>
      <PageHeader
        title={property.title}
        description={[property.location || property.city, property.asset_class ? label(property.asset_class) : null, property.reference_code].filter(Boolean).join(" · ")}
        actions={<StatusBadge tone="navy">Read-only source record</StatusBadge>}
      />
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge tone={statusTone(property.status ?? "")}>{label(property.status || "unlisted")}</StatusBadge>
        {property.featured ? <StatusBadge tone="gold">Featured</StatusBadge> : null}
        {property.published === true ? <StatusBadge tone="success">Published at source</StatusBadge> : null}
        <span className="text-xs text-muted-foreground">Last source update {property.remote_updated_at ? formatDateTime(property.remote_updated_at) : "not supplied"}</span>
      </div>

      <div className="grid gap-5 xl:grid-cols-3">
        <div className="space-y-5 xl:col-span-2">
          {primaryImage ? (
            <Panel title="Property media" description={`${property.images.length} source image${property.images.length === 1 ? "" : "s"}`}>
              <div className="space-y-3">
                <img src={primaryImage.url} alt={primaryImage.alt || property.title} className="max-h-[32rem] w-full rounded-sm border border-border object-cover" />
                {property.images.length > 1 ? (
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                    {property.images.slice(1).map((image, index) => <img key={image.key || image.url} src={image.url} alt={image.alt || `${property.title} image ${index + 2}`} className="aspect-[4/3] w-full rounded-sm border border-border object-cover" />)}
                  </div>
                ) : null}
              </div>
            </Panel>
          ) : null}

          <Panel title="Property description" description="Content supplied by the source record; no figures have been inferred.">
            {property.summary ? <p className="mb-4 text-sm leading-6 text-foreground">{property.summary}</p> : null}
            <PortableTextContent value={description} empty="No full description is supplied in this source record." />
          </Panel>

          <Panel title="Financial & investment metrics" description="Undisclosed values remain blank rather than being estimated.">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <DetailItem label={property.price_basis ? `Price · ${property.price_basis}` : "Price"} value={priceValue(property)} />
              <DetailItem label="Guide price" value={text(property.guide_price)} />
              <DetailItem label="Reserve price" value={text(property.reserve_price)} />
              <DetailItem label="Minimum ticket" value={moneyOrBlank(property.investment_size_min, property.price_currency)} />
              <DetailItem label="Maximum ticket" value={moneyOrBlank(property.investment_size_max, property.price_currency)} />
              {moneyFields(property).map((metric) => <DetailItem key={metric.label} label={metric.label} value={metric.value} />)}

            </div>
          </Panel>

          {Object.keys(property.facts).length > 0 ? (
            <Panel title="Property facts">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{factMetrics(property).map((metric) => <DetailItem key={metric.label} label={metric.label} value={metric.value} />)}</div>
            </Panel>
          ) : null}

          {property.lease_profile.length > 0 ? (
            <Panel title="Lease profile">
              <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="border-b border-border text-left">{["Tenant", "Area / share", "Lease expiry", "Annual income"].map((heading) => <th key={heading} className="label-caps px-3 py-2">{heading}</th>)}</tr></thead><tbody>{property.lease_profile.map((lease, index) => <tr key={`${lease.tenant || "tenant"}-${index}`} className="border-b border-border/70 last:border-0"><td className="px-3 py-2">{text(lease.tenant)}</td><td className="px-3 py-2 text-muted-foreground">{text(lease.area)}</td><td className="px-3 py-2 text-muted-foreground">{text(lease.expires)}</td><td className="px-3 py-2 text-muted-foreground">{moneyOrBlank(lease.income ?? null, stringValue(property.financials["financialCurrency"]) || property.price_currency)}</td></tr>)}</tbody></table></div>
            </Panel>
          ) : null}

          {property.key_highlights?.length || property.key_risks?.length ? (
            <div className="grid gap-5 lg:grid-cols-2">
              {property.key_highlights?.length ? <Panel title="Key highlights"><StringList values={property.key_highlights} /></Panel> : null}
              {property.key_risks?.length ? <Panel title="Key risks & considerations"><StringList values={property.key_risks} /></Panel> : null}
            </div>
          ) : null}

          {Object.keys(property.conditions_of_sale).length > 0 ? (
            <Panel title="Conditions of sale" description="Terms are specific to this source lot and must be verified against the legal pack.">
              <div className="grid gap-4 sm:grid-cols-2">{conditionMetrics(property).map((metric) => <DetailItem key={metric.label} label={metric.label} value={metric.value} />)}</div>
              {stringArray(property.conditions_of_sale['summaryPoints']).length ? <div className="mt-5"><p className="label-caps mb-2">Summary</p><StringList values={stringArray(property.conditions_of_sale['summaryPoints'])} /></div> : null}
            </Panel>
          ) : null}
        </div>

        <div className="space-y-5">
          <Panel title="Listing attribution" description="Only source-declared parties are shown.">
            <div className="space-y-4">
              {sellingParty ? <DetailItem label="Selling party" value={sellingParty} /> : null}
              {auctionHouse ? <DetailItem label="Auction house / listing contact" value={auctionHouse} /> : null}
              {viewingDetails ? <DetailItem label="Viewing details" value={viewingDetails} /> : null}
              {linkedOpportunity ? <DetailItem label="Linked opportunity" value={linkedOpportunity} /> : null}
              {!sellingParty && !auctionHouse && !linkedOpportunity ? <p className="text-sm text-muted-foreground">No listing-agent attribution is stored in this source record.</p> : null}
            </div>
          </Panel>

          <Panel title="Property details">
            <div className="space-y-4">
              <DetailItem label="Country" value={text(property.country)} />
              <DetailItem label="City / market" value={text(property.city)} />
              <DetailItem label="District / submarket" value={text(property.district || property.region)} />
              <DetailItem label="Deal structure" value={text(property.deal_structure ? label(property.deal_structure) : null)} />
              <DetailItem label="Tenure" value={text(property.tenure)} />
              <DetailItem label="Size" value={text(property.size_text)} />
              <DetailItem label="Auction date" value={property.auction_date ? formatDateTime(property.auction_date) : "—"} />
            </div>
          </Panel>

          <Panel title="Source provenance" description="This imported record cannot overwrite or edit the internal asset register.">
            <div className="space-y-4">
              <DetailItem label="Portfolio" value={property.source?.display_name || "Configured portfolio"} />
              <DetailItem label="Document type" value={property.document_type} />
              <DetailItem label="Project ID" value={<span className="break-all font-mono text-xs">{property.project_id}</span>} />
              <DetailItem label="Dataset" value={property.dataset} />
              <DetailItem label="Source document" value={<span className="break-all font-mono text-xs">{property.document_id}</span>} />
              <DetailItem label="Imported" value={formatDateTime(property.synced_at)} />
            </div>
          </Panel>

          {publicUrl ? <Button asChild variant="outline" className="w-full"><a href={publicUrl} target="_blank" rel="noopener noreferrer">Open published source listing</a></Button> : null}
        </div>
      </div>
    </div>
  );
}

function priceValue(property: ImportedProperty): string {
  return property.price_amount !== null ? formatMoney(property.price_amount, property.price_currency || "KES") : "Not disclosed";
}

function moneyOrBlank(value: number | null | undefined, currency: string | null): string {
  return value === null || value === undefined ? "Not disclosed" : formatMoney(value, currency || "KES");
}

function moneyFields(property: ImportedProperty): { label: string; value: string }[] {
  const currency = stringValue(property.financials["financialCurrency"]) || property.price_currency;
  const definitions: { key: string; label: string; kind: "money" | "percent" | "years" }[] = [
    { key: "grossIncomeAnnual", label: "Gross annual income", kind: "money" },
    { key: "operatingExpenses", label: "Annual operating expenses", kind: "money" },
    { key: "noi", label: "Net operating income", kind: "money" },
    { key: "grossYieldPct", label: "Gross yield", kind: "percent" },
    { key: "netYieldPct", label: "Net yield", kind: "percent" },
    { key: "occupancyPct", label: "Occupancy", kind: "percent" },
    { key: "waultYears", label: "WAULT", kind: "years" },
  ];
  return definitions.map((definition) => {
    const value = property.financials[definition.key];
    const numeric = typeof value === "number" && Number.isFinite(value) ? value : null;
    return {
      label: definition.label,
      value: numeric === null ? "Not disclosed" : definition.kind === "money" ? moneyOrBlank(numeric, currency) : formatNumber(numeric, definition.kind === "percent" ? "%" : " years"),
    };
  });
}

function factMetrics(property: ImportedProperty): { label: string; value: string }[] {
  const names: Record<string, string> = {
    saleType: "Sale type", tenure: "Tenure", subtype: "Subtype", buildingClass: "Building class", yearBuilt: "Year built", pricePerSf: "Price per sq ft", grossAnnualRent: "Gross annual rent", tenancy: "Tenancy", buildingHeight: "Stories", far: "Floor area ratio", lotSizeAc: "Lot size (acres)", buildingSf: "Building area (sq ft)", occupancy: "Occupancy (%)", noi: "NOI",
  };
  return Object.entries(names).map(([key, labelText]) => {
    const value = property.facts[key];
    const rendered = typeof value === "number" ? String(value) : typeof value === "string" ? value : "Not disclosed";
    return { label: labelText, value: rendered };
  });
}

function conditionMetrics(property: ImportedProperty): { label: string; value: string }[] {
  const names: Record<string, string> = {
    jurisdiction: "Jurisdiction", depositPercent: "Deposit (%)", depositDue: "Deposit due", depositPaymentMethod: "Deposit payment method", depositPayee: "Deposit payee", balanceDays: "Balance due within (days)", buyersPremium: "Buyer's premium", documentLabel: "Legal document",
  };
  return Object.entries(names).map(([key, labelText]) => ({ label: labelText, value: stringValue(property.conditions_of_sale[key]) || "Not disclosed" }));
}

function PortableTextContent({ value, empty }: { value: unknown; empty: string }) {
  if (!Array.isArray(value) || value.length === 0) return <p className="text-sm text-muted-foreground">{empty}</p>;
  const blocks = value.filter((block): block is PortableTextBlock => !!block && typeof block === "object");
  if (!blocks.length) return <p className="text-sm text-muted-foreground">{empty}</p>;
  return <div className="space-y-3 text-sm leading-6 text-foreground">{blocks.map((block, index) => {
    const content = block.children?.map((child, childIndex) => {
      const marks = new Set(child.marks ?? []);
      const link = marks.has("link") ? block.markDefs?.find((definition) => definition._key && marks.has(definition._key) && definition._type === "link") : null;
      let node: React.ReactNode = child.text || "";
      if (marks.has("strong")) node = <strong>{node}</strong>;
      if (marks.has("em")) node = <em>{node}</em>;
      if (marks.has("code")) node = <code>{node}</code>;
      if (link?.href && /^https?:\/\//i.test(link.href)) node = <a className="text-primary underline" href={link.href} target="_blank" rel="noopener noreferrer">{node}</a>;
      return <span key={child._key || childIndex}>{node}</span>;
    });
    const plain = block.children?.map((child) => child.text || "").join("") || "";
    if (!plain.trim()) return null;
    if (block.style === "h2" || block.style === "h3") return <h3 key={block._key || index} className="pt-2 font-semibold">{content}</h3>;
    if (block.style === "blockquote") return <blockquote key={block._key || index} className="border-l-2 border-border pl-3 text-muted-foreground">{content}</blockquote>;
    if (block.style === "normal" || !block.style || block.style === "h4") return <p key={block._key || index}>{content}</p>;
    return <p key={block._key || index}>{block.style === "bullet" ? "• " : ""}{content}</p>;
  })}</div>;
}

function StringList({ values }: { values: string[] }) {
  return <ul className="list-disc space-y-2 pl-5 text-sm leading-6 text-muted-foreground">{values.map((value, index) => <li key={`${value}-${index}`}>{value}</li>)}</ul>;
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}
function stringValue(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}
function label(value: string): string {
  return value.replace(/_/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}
