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
  const broker = recordValue(attribution.broker);
  const brokerName = stringValue(broker["name"]);
  const brokerTitle = stringValue(broker["title"]);
  const brokerEmail = stringValue(broker["email"]);
  const brokerPhone = stringValue(broker["phone"]);
  const developer = stringValue(attribution.developer);
  const documents = property.documents ?? [];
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
              <DetailItem label={property.price_basis && property.price_amount !== null ? `Price · ${property.price_basis}` : "Price"} value={priceValue(property)} />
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
              {auctionHouse ? <DetailItem label="Auction house" value={auctionHouse} /> : null}
              {viewingDetails ? <DetailItem label="Viewing details" value={viewingDetails} /> : null}
              {linkedOpportunity ? <DetailItem label="Linked opportunity" value={linkedOpportunity} /> : null}
              {brokerName || brokerTitle ? <DetailItem label="Listing contact" value={[brokerName, brokerTitle].filter(Boolean).join(" · ")} /> : null}
              {brokerEmail ? <DetailItem label="Contact email" value={brokerEmail} /> : null}
              {brokerPhone ? <DetailItem label="Contact phone" value={brokerPhone} /> : null}
              {developer ? <DetailItem label="Developer" value={developer} /> : null}
              {!sellingParty && !auctionHouse && !linkedOpportunity && !brokerName && !brokerTitle && !brokerEmail && !developer ? <p className="text-sm text-muted-foreground">No listing-agent attribution is stored in this source record.</p> : null}
            </div>
          </Panel>

          <Panel title="Property documents" description="Source documents attached to this property in Sanity.">
            {documents.length ? (
              <div className="space-y-3">
                {documents.map((document, index) => (
                  <div key={`${document.url}-${index}`} className="rounded-sm border border-border/70 p-3">
                    <p className="text-sm font-medium text-foreground">{document.label}</p>
                    <p className="mt-0.5 break-all text-xs text-muted-foreground">
                      {[document.file_name, document.extension?.toUpperCase(), document.size ? formatFileSize(document.size) : null].filter(Boolean).join(" · ")}
                    </p>
                    <a href={document.url} target="_blank" rel="noopener noreferrer" className="mt-1.5 inline-block text-xs font-medium text-primary hover:underline">
                      Open document
                    </a>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">No documents are attached to this source record.</p>
            )}
            <Button asChild variant="outline" className="mt-4 w-full">
              <Link to="/studio">Open Sanity Studio</Link>
            </Button>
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
  if (property.price_amount !== null) return formatMoney(property.price_amount, property.price_currency || "KES");
  if (property.price_basis) return property.price_basis;
  return "Not disclosed";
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
  const base = definitions.map((definition) => {
    const value = property.financials[definition.key];
    const numeric = typeof value === "number" && Number.isFinite(value) ? value : null;
    return {
      label: definition.label,
      value: numeric === null ? "Not disclosed" : definition.kind === "money" ? moneyOrBlank(numeric, currency) : formatNumber(numeric, definition.kind === "percent" ? "%" : " years"),
    };
  });
  const extras: { key: string; label: string; kind: "money" | "number" | "text" }[] = [
    { key: "monthlyIncome", label: "Monthly income", kind: "money" },
    { key: "yieldText", label: "Yield / ROI", kind: "text" },
    { key: "totalROI", label: "Total ROI", kind: "text" },
    { key: "appreciationRate", label: "Appreciation", kind: "text" },
    { key: "paybackPeriod", label: "Payback period", kind: "text" },
  ];
  const extraRows = extras.flatMap((definition) => {
    const value = property.financials[definition.key];
    if (value === null || value === undefined || value === "") return [];
    if (definition.kind === "money") {
      const numeric = typeof value === "number" ? value : parseNumeric(value);
      if (numeric === null) return [];
      return [{ label: definition.label, value: moneyOrBlank(numeric, currency) }];
    }
    if (definition.kind === "number") {
      const numeric = typeof value === "number" ? value : parseNumeric(value);
      return numeric === null ? [] : [{ label: definition.label, value: formatNumber(numeric) }];
    }
    return [{ label: definition.label, value: String(value) }];
  });
  return [...base, ...extraRows];
}

function factMetrics(property: ImportedProperty): { label: string; value: string }[] {
  const names: Record<string, string> = {
    saleType: "Sale type",
    tenure: "Tenure",
    subtype: "Subtype",
    buildingClass: "Building class",
    yearBuilt: "Year built",
    pricePerSf: "Price per sq ft",
    grossAnnualRent: "Gross annual rent",
    tenancy: "Tenancy",
    buildingHeight: "Stories",
    far: "Floor area ratio",
    lotSizeAc: "Lot size (acres)",
    buildingSf: "Building area (sq ft)",
    occupancy: "Occupancy (%)",
    noi: "NOI",
    propertyType: "Property type",
    bedrooms: "Bedrooms",
    bathrooms: "Bathrooms",
    parkingSpaces: "Parking spaces",
    floor: "Floor",
    developer: "Developer",
    developmentName: "Development",
    buildingName: "Building",
    industrialType: "Industrial type",
    landTenure: "Land tenure",
    paymentPlan: "Payment plan",
    completionDate: "Completion date",
    serviceCharge: "Service charge",
    referenceCode: "Reference code",
    zipCode: "Postcode",
    address: "Address",
    emirate: "Emirate",
    community: "Community",
    squareFootage: "Square footage",
    sizeSqft: "Size (sq ft)",
    grossFloorArea: "Gross floor area (sq ft)",
    siteArea: "Site area",
    annualYield: "Annual yield",
    yield: "Yield",
    occupancyRate: "Occupancy rate",
  };
  const rows: { label: string; value: string }[] = [];
  const seen = new Set<string>();
  const addRow = (key: string, labelText: string, value: unknown) => {
    const rendered = renderFactValue(value);
    if (!rendered) return;
    rows.push({ label: labelText, value: rendered });
    seen.add(key);
  };
  for (const [key, labelText] of Object.entries(names)) {
    if (key in property.facts) addRow(key, labelText, property.facts[key]);
  }
  for (const [key, value] of Object.entries(property.facts)) {
    if (seen.has(key)) continue;
    addRow(key, factLabel(key), value);
  }
  return rows;
}

function factLabel(key: string): string {
  return key
    .replace(/[_-]+/g, " ")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function renderFactValue(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "number") return Number.isFinite(value) ? value.toLocaleString("en-US", { maximumFractionDigits: 2 }) : null;
  if (typeof value === "string") return value.trim() || null;
  if (Array.isArray(value)) {
    const parts = value.map((item) => (typeof item === "string" || typeof item === "number" ? String(item) : null)).filter(Boolean);
    return parts.length ? parts.join(", ") : null;
  }
  return null;
}

function parseNumeric(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value !== "string") return null;
  const match = value.replace(/,/g, "").match(/-?\d+(?:\.\d+)?/);
  if (!match) return null;
  const parsed = Number(match[0]);
  return Number.isFinite(parsed) ? parsed : null;
}

function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10240 ? 1 : 0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function conditionMetrics(property: ImportedProperty): { label: string; value: string }[] {
  const names: Record<string, string> = {
    jurisdiction: "Jurisdiction", depositPercent: "Deposit (%)", depositDue: "Deposit due", depositPaymentMethod: "Deposit payment method", depositPayee: "Deposit payee", balanceDays: "Balance due within (days)", buyersPremium: "Buyer's premium", documentLabel: "Legal document",
  };
  return Object.entries(names).map(([key, labelText]) => ({ label: labelText, value: stringValue(property.conditions_of_sale[key]) || "Not disclosed" }));
}

function PortableTextContent({ value, empty }: { value: unknown; empty: string }) {
  if (typeof value === "string") {
    const paragraphs = value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    if (!paragraphs.length) return <p className="text-sm text-muted-foreground">{empty}</p>;
    return <div className="space-y-3 text-sm leading-6 text-foreground">{paragraphs.map((paragraph, index) => <p key={index}>{paragraph}</p>)}</div>;
  }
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
function recordValue(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}
function label(value: string): string {
  return value.replace(/_/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}
