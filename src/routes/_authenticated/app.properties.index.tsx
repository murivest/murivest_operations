import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMemo } from "react";
import { toast } from "sonner";

import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { PROPERTY_STATUS, PROPERTY_TYPES, REVIEW_STATUS, optionsOf } from "@/lib/constants";
import { formatMoney, text } from "@/lib/format";
import { apiRequest, jsonRequest } from "@/lib/server-api";
import {
  Cell,
  DataTable,
  EmptyState,
  LoadingState,
  PageHeader,
  Panel,
  Row,
  SearchInput,
  StatusBadge,
  statusTone,
} from "@/components/app/ui-kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { DISCOVER_SOURCE_OPTIONS, type DiscoverSource } from "@/sanity/schemaTypes/portfolio";
import type { ImportedPortfolioDocument, ImportedProperty } from "@/sanity/schemaTypes/portfolio-types";
import type { PropertiesSearch, PropertyView } from "@/lib/property-search";

const ALL = "all";

export const Route = createFileRoute("/_authenticated/app/properties/")({
  validateSearch: (search: Record<string, unknown>): PropertiesSearch => ({
    view: search["view"] === "internal" ? "internal" : "portfolio",
    market: DISCOVER_SOURCE_OPTIONS.some((option) => option.key === search["market"])
      ? (search["market"] as DiscoverSource)
      : "all",
    q: typeof search["q"] === "string" ? search["q"] : "",
    assetClass: typeof search["assetClass"] === "string" ? search["assetClass"] : ALL,
    importedStatus: typeof search["importedStatus"] === "string" ? search["importedStatus"] : ALL,
    currency: typeof search["currency"] === "string" ? search["currency"] : ALL,
    minPrice: typeof search["minPrice"] === "string" ? search["minPrice"] : "",
    maxPrice: typeof search["maxPrice"] === "string" ? search["maxPrice"] : "",
    internalStatus: typeof search["internalStatus"] === "string" ? search["internalStatus"] : ALL,
    internalType: typeof search["internalType"] === "string" ? search["internalType"] : ALL,
  }),
  component: PropertiesPage,
});

function PropertiesPage() {
  const search = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });

  function updateSearch(patch: Partial<PropertiesSearch>) {
    void navigate({ replace: true, search: (previous) => ({ ...previous, ...patch }) });
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Properties"
        description="Explore the read-only Sanity property portfolio and its synced documents, or switch to the internal asset register."
        actions={<RegisterActions view={search.view} />}
      />

      <div className="inline-flex flex-wrap rounded-md border border-border bg-muted/40 p-1" aria-label="Property register view">
        <Button
          type="button"
          size="sm"
          variant={search.view === "portfolio" ? "default" : "ghost"}
          onClick={() => updateSearch({ view: "portfolio" })}
        >
          Property portfolio
        </Button>
        <Button
          type="button"
          size="sm"
          variant={search.view === "internal" ? "default" : "ghost"}
          onClick={() => updateSearch({ view: "internal" })}
        >
          Internal asset register
        </Button>
      </div>

      {search.view === "internal" ? (
        <InternalProperties search={search} updateSearch={updateSearch} />
      ) : (
        <ImportedProperties search={search} updateSearch={updateSearch} />
      )}
    </div>
  );
}

function RegisterActions({ view }: { view: PropertyView }) {
  const { can } = useAuth();
  if (view === "portfolio") {
    return (
      <Button asChild size="sm" variant="outline">
        <Link to="/studio">Open Sanity Studio</Link>
      </Button>
    );
  }
  return can("worklog.create") ? (
    <Button asChild size="sm">
      <Link to="/app/work-log">+ Log Work Done</Link>
    </Button>
  ) : null;
}

interface PropertyRow {
  id: string;
  name: string;
  reference: string | null;
  location: string | null;
  city: string | null;
  property_type: string | null;
  price: number | null;
  price_currency: string | null;
  status: string;
  review_status: keyof typeof REVIEW_STATUS | null;
  updated_at: string;
}

function InternalProperties({
  search,
  updateSearch,
}: {
  search: PropertiesSearch;
  updateSearch: (patch: Partial<PropertiesSearch>) => void;
}) {
  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ["properties", search.internalStatus, search.internalType],
    queryFn: async () => {
      let query = supabase
        .from("properties")
        .select("id, name, reference, location, city, property_type, price, price_currency, status, review_status, updated_at")
        .is("deleted_at", null)
        .order("updated_at", { ascending: false });
      if (search.internalStatus !== ALL) {
        query = query.eq("status", search.internalStatus as "draft" | "internal_review" | "approved" | "published" | "needs_update" | "archived");
      }
      if (search.internalType !== ALL) query = query.eq("property_type", search.internalType);
      const { data, error } = await query;
      if (error) throw error;
      return (data ?? []) as PropertyRow[];
    },
  });

  const rows = useMemo(() => {
    const needle = search.q.trim().toLowerCase();
    if (!needle) return data ?? [];
    return (data ?? []).filter((property) =>
      [property.name, property.reference, property.location, property.city]
        .filter((value): value is string => typeof value === "string" && value.length > 0)
        .some((value) => value.toLowerCase().includes(needle)),
    );
  }, [data, search.q]);
  const total = data?.length ?? 0;

  return (
    <>
      <p className="text-sm text-muted-foreground">
        Work on these listings is recorded in the Work Log and paid through your Wallet.
      </p>
      <PropertyFilterCount rows={rows.length} total={total} noun="property" />
      <div className="flex flex-wrap items-center gap-2">
        <SearchInput value={search.q} onChange={(q) => updateSearch({ q })} placeholder="Search name, reference…" />
        <Select value={search.internalStatus} onValueChange={(internalStatus) => updateSearch({ internalStatus })}>
          <SelectTrigger className="w-48" aria-label="Filter internal properties by status"><SelectValue placeholder="Status" /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>All statuses</SelectItem>
            {optionsOf(PROPERTY_STATUS).map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={search.internalType} onValueChange={(internalType) => updateSearch({ internalType })}>
          <SelectTrigger className="w-48" aria-label="Filter internal properties by type"><SelectValue placeholder="Type" /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>All types</SelectItem>
            {PROPERTY_TYPES.map((type) => <SelectItem key={type} value={type}>{type}</SelectItem>)}
          </SelectContent>
        </Select>
        <Button type="button" variant="outline" size="sm" onClick={() => refetch()} disabled={isFetching}>
          {isFetching ? "Refreshing…" : "Refresh"}
        </Button>
      </div>
      {isLoading ? (
        <LoadingState label="Loading properties…" />
      ) : isError ? (
        <EmptyState message="Could not load properties." hint={(error as Error)?.message ?? "Try refreshing the page."} />
      ) : (
        <DataTable columns={["Property", "Type", "Location", "Price", "Status", "Review", ""]} empty={rows.length === 0}>
          {rows.map((property) => (
            <Row key={property.id}>
              <Cell><p className="font-medium">{property.name}</p><p className="text-xs text-muted-foreground">{text(property.reference)}</p></Cell>
              <Cell muted>{text(property.property_type)}</Cell>
              <Cell muted>{text(property.location || property.city)}</Cell>
              <Cell muted>{formatMoney(property.price, property.price_currency ?? "KES")}</Cell>
              <Cell><StatusBadge tone={statusTone(property.status)}>{PROPERTY_STATUS[property.status as keyof typeof PROPERTY_STATUS] ?? property.status}</StatusBadge></Cell>
              <Cell muted>{property.review_status ? REVIEW_STATUS[property.review_status] ?? property.review_status : "—"}</Cell>
              <Cell><Link to="/app/properties/$propertyId" params={{ propertyId: property.id }} className="text-xs font-medium text-primary hover:underline">Open</Link></Cell>
            </Row>
          ))}
        </DataTable>
      )}
    </>
  );
}

type PortfolioResponse = {
  properties: ImportedProperty[];
  documents?: ImportedPortfolioDocument[];
  sources: { source_key: string; display_name: string; last_sync_completed_at: string | null; last_error: string | null }[];
};
type SyncResponse = {
  status: string;
  upserted: number;
  deactivated: number;
  documentsUpserted?: number;
  documentsDeactivated?: number;
  sources: { displayName: string; fetched: number; error?: string }[];
};

function ImportedProperties({
  search,
  updateSearch,
}: {
  search: PropertiesSearch;
  updateSearch: (patch: Partial<PropertiesSearch>) => void;
}) {
  const { can } = useAuth();
  const portfolio = useQuery({
    queryKey: ["imported-property-portfolio"],
    queryFn: () => apiRequest<PortfolioResponse>("/api/properties/imported/"),
  });
  const sync = useMutation({
    mutationFn: () => apiRequest<SyncResponse>("/api/properties/sync", jsonRequest("POST", {})),
    onSuccess: async (summary) => {
      await portfolio.refetch();
      const failures = summary.sources.filter((source) => source.error);
      const documentCount = summary.documentsUpserted ?? 0;
      const importedLabel = `${summary.upserted} propert${summary.upserted === 1 ? "y" : "ies"} and ${documentCount} document${documentCount === 1 ? "" : "s"} imported`;
      if (failures.length) {
        toast.warning(`${importedLabel}; ${failures.length} source${failures.length === 1 ? "" : "s"} need attention.`);
      } else {
        toast.success(`${importedLabel} from ${summary.sources.length} configured source${summary.sources.length === 1 ? "" : "s"}.`);
      }
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "The property import failed."),
  });

  const properties = useMemo(() => portfolio.data?.properties ?? [], [portfolio.data?.properties]);
  const portfolioDocuments = useMemo(() => portfolio.data?.documents ?? [], [portfolio.data?.documents]);
  const assetClasses = useMemo(() => uniqueValues(properties.map((property) => property.asset_class)), [properties]);
  const statuses = useMemo(() => uniqueValues(properties.map((property) => property.status)), [properties]);
  const currencies = useMemo(() => uniqueValues(properties.filter((property) => property.price_amount !== null).map((property) => property.price_currency)), [properties]);
  const minPrice = parsePrice(search.minPrice);
  const maxPrice = parsePrice(search.maxPrice);
  const hasPriceRange = minPrice !== null || maxPrice !== null;
  const needsCurrency = hasPriceRange && search.currency === ALL;

  const rows = useMemo(() => {
    const needle = search.q.trim().toLowerCase();
    return properties.filter((property) => {
      if (search.market !== ALL && !matchesMarket(property, search.market)) return false;
      if (search.assetClass !== ALL && property.asset_class !== search.assetClass) return false;
      if (search.importedStatus !== ALL && property.status !== search.importedStatus) return false;
      if (needle && ![property.title, property.reference_code, property.location, property.city, property.summary]
        .some((value) => value?.toLowerCase().includes(needle))) return false;
      if (hasPriceRange && search.currency !== ALL) {
        if (property.price_currency !== search.currency || property.price_amount === null) return false;
        if (minPrice !== null && property.price_amount < minPrice) return false;
        if (maxPrice !== null && property.price_amount > maxPrice) return false;
      }
      return true;
    });
  }, [properties, search, hasPriceRange, minPrice, maxPrice]);
  const sourceNames = useMemo(() => new Map((portfolio.data?.sources ?? []).map((source) => [source.source_key, source.display_name])), [portfolio.data?.sources]);

  return (
    <>
      <div className="flex flex-wrap gap-1 border-b border-border pb-3" aria-label="Property markets">
        <Button type="button" size="sm" variant={search.market === "all" ? "secondary" : "ghost"} onClick={() => updateSearch({ market: "all" })}>All properties</Button>
        {DISCOVER_SOURCE_OPTIONS.map((option) => (
          <Button key={option.key} type="button" size="sm" variant={search.market === option.key ? "secondary" : "ghost"} onClick={() => updateSearch({ market: option.key })}>{option.label}</Button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <SearchInput value={search.q} onChange={(q) => updateSearch({ q })} placeholder="Search title, location, reference…" />
        <Select value={search.assetClass} onValueChange={(assetClass) => updateSearch({ assetClass })}>
          <SelectTrigger className="w-52" aria-label="Filter by asset class"><SelectValue placeholder="Asset class" /></SelectTrigger>
          <SelectContent><SelectItem value={ALL}>All asset classes</SelectItem>{assetClasses.map((value) => <SelectItem key={value} value={value}>{label(value)}</SelectItem>)}</SelectContent>
        </Select>
        <Select value={search.importedStatus} onValueChange={(importedStatus) => updateSearch({ importedStatus })}>
          <SelectTrigger className="w-44" aria-label="Filter portfolio by status"><SelectValue placeholder="Status" /></SelectTrigger>
          <SelectContent><SelectItem value={ALL}>All statuses</SelectItem>{statuses.map((value) => <SelectItem key={value} value={value}>{label(value)}</SelectItem>)}</SelectContent>
        </Select>
        <Select value={search.currency} onValueChange={(currency) => updateSearch({ currency })}>
          <SelectTrigger className="w-40" aria-label="Price currency"><SelectValue placeholder="Currency" /></SelectTrigger>
          <SelectContent><SelectItem value={ALL}>All currencies</SelectItem>{currencies.map((value) => <SelectItem key={value} value={value}>{value}</SelectItem>)}</SelectContent>
        </Select>
        <Input className="w-32" type="number" min="0" value={search.minPrice} onChange={(event) => updateSearch({ minPrice: event.target.value })} placeholder="Min price" aria-label="Minimum price" />
        <Input className="w-32" type="number" min="0" value={search.maxPrice} onChange={(event) => updateSearch({ maxPrice: event.target.value })} placeholder="Max price" aria-label="Maximum price" />
        <Button type="button" variant="outline" size="sm" onClick={() => portfolio.refetch()} disabled={portfolio.isFetching}>{portfolio.isFetching ? "Refreshing…" : "Refresh"}</Button>
        {can("properties.import") ? <Button type="button" size="sm" onClick={() => sync.mutate()} disabled={sync.isPending}>{sync.isPending ? "Importing…" : "Import latest listings"}</Button> : null}
      </div>
      <p className="text-xs text-muted-foreground">
        {needsCurrency ? "Select one currency to apply the minimum or maximum price range. Currencies are never merged or converted using invented rates. " : ""}
        Imported records are read-only; source document types are shown for provenance.
      </p>
      <PropertyFilterCount rows={rows.length} total={properties.length} noun="listing" />

      {portfolioDocuments.length > 0 ? (
        <Panel
          title="Property documents from Sanity"
          description="Document-library files synced from the configured Sanity projects. Open a document directly or manage the source in Sanity Studio."
          actions={
            <Button asChild size="sm" variant="outline">
              <Link to="/studio">Sanity Studio</Link>
            </Button>
          }
        >
          <div className="grid gap-3 md:grid-cols-2">
            {portfolioDocuments.map((document) => (
              <div key={document.id} className="flex items-start justify-between gap-3 rounded-sm border border-border/70 p-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-foreground">{document.title}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {[label(document.doc_type || document.document_type), document.file_extension?.toUpperCase(), document.publish_date ? new Date(document.publish_date).getFullYear() : null].filter(Boolean).join(" · ")}
                  </p>
                  {document.description ? <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{document.description}</p> : null}
                </div>
                {document.file_url ? (
                  <a href={document.file_url} target="_blank" rel="noopener noreferrer" className="shrink-0 text-xs font-medium text-primary hover:underline">Open</a>
                ) : (
                  <span className="shrink-0 text-xs text-muted-foreground">No file</span>
                )}
              </div>
            ))}
          </div>
        </Panel>
      ) : null}

      {portfolio.isLoading ? <LoadingState label="Loading property portfolio…" /> : portfolio.isError ? (
        <EmptyState message="Could not load the property portfolio." hint={portfolio.error instanceof Error ? portfolio.error.message : "An administrator may need to run the first import."} />
      ) : (
        <DataTable columns={["Property", "Market", "Asset class", "Price guidance", "Status", "Documents", "Source", ""]} empty={rows.length === 0}>
          {rows.map((property) => (
            <Row key={property.id}>
              <Cell><p className="font-medium">{property.title}</p><p className="text-xs text-muted-foreground">{text(property.reference_code || property.document_type)}</p><p className="mt-1 line-clamp-2 max-w-md text-xs text-muted-foreground">{text(property.summary)}</p></Cell>
              <Cell muted>{text(property.location || [property.city, property.country].filter(Boolean).join(", "))}</Cell>
              <Cell muted>{text(property.asset_class ? label(property.asset_class) : null)}</Cell>
              <Cell muted>{importedPrice(property)}</Cell>
              <Cell><StatusBadge tone={statusTone(property.status ?? "")}>{label(property.status || "unlisted")}</StatusBadge></Cell>
              <Cell muted>
                {property.documents?.length ? (
                  <div className="space-y-1">
                    {property.documents.slice(0, 3).map((document) => (
                      <a key={document.url} href={document.url} target="_blank" rel="noopener noreferrer" className="block whitespace-nowrap text-xs font-medium text-primary hover:underline">
                        {document.label}
                      </a>
                    ))}
                    {property.documents.length > 3 ? <span className="text-xs text-muted-foreground">+{property.documents.length - 3} more</span> : null}
                  </div>
                ) : (
                  "None"
                )}
              </Cell>
              <Cell muted><p>{sourceNames.get(property.source?.source_key ?? "") || property.source?.display_name || "Configured portfolio"}</p><p className="mt-1 text-xs">{property.document_type}</p></Cell>
              <Cell><Link to="/app/properties/imported/$importId" params={{ importId: property.id }} className="text-xs font-medium text-primary hover:underline">View listing</Link></Cell>
            </Row>
          ))}
        </DataTable>
      )}
    </>
  );
}

function PropertyFilterCount({ rows, total, noun }: { rows: number; total: number; noun: string }) {
  return <p className="text-xs text-muted-foreground">{rows === total ? `${total} ${noun}${total === 1 ? "" : noun === "property" ? "ies" : "s"}` : `${rows} of ${total} ${noun}${noun === "property" ? "ies" : "s"}`}</p>;
}

function uniqueValues(values: (string | null)[]): string[] {
  return [...new Set(values.filter((value): value is string => !!value))].sort((a, b) => a.localeCompare(b));
}

function parsePrice(value: string): number | null {
  if (!value.trim()) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

function matchesMarket(property: ImportedProperty, market: DiscoverSource): boolean {
  if (market === "all") return true;
  if (market === "auction") return property.document_type === "auctionProperty" || property.listing_type === "auction";
  if (market === "off_market") return property.listing_type === "off_market" || property.status === "off_market";
  const countries: Record<string, string> = { kenya: "Kenya", uk: "United Kingdom", uae: "United Arab Emirates", singapore: "Singapore", us: "United States" };
  return property.country === countries[market];
}

function importedPrice(property: ImportedProperty): string {
  if (property.price_amount !== null) return `${formatMoney(property.price_amount, property.price_currency || "KES")}${property.price_basis ? ` · ${property.price_basis}` : ""}`;
  if (property.price_basis) return property.price_basis;
  if (property.guide_price) return `Guide: ${property.guide_price}`;
  if (property.reserve_price) return `Reserve: ${property.reserve_price}`;
  return "Not disclosed";
}

function label(value: string): string {
  return value.replace(/_/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}
