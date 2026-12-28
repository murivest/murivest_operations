import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, createFileRoute } from "@tanstack/react-router";
import { FileText, RefreshCw } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { AppShell } from "@/components/app/AppShell";
import {
  EmptyState,
  LoadingState,
  PageHeader,
  Panel,
  SearchInput,
  StatCard,
  StatusBadge,
  statusTone,
} from "@/components/app/ui-kit";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth";
import { formatDateTime } from "@/lib/format";
import { propertySearch } from "@/lib/property-search";
import { apiRequest, jsonRequest } from "@/lib/server-api";
import type {
  ImportedPortfolioDocument,
  ImportedProperty,
  ImportedPropertyDocument,
} from "@/sanity/schemaTypes/portfolio-types";

export const Route = createFileRoute("/_authenticated/studio")({
  component: StudioPage,
});

type PortfolioResponse = {
  properties: ImportedProperty[];
  documents?: ImportedPortfolioDocument[];
  sources: {
    source_key: string;
    display_name: string;
    last_sync_completed_at: string | null;
    last_error: string | null;
  }[];
};

type SyncResponse = {
  status: string;
  upserted: number;
  deactivated: number;
  documentsUpserted?: number;
  documentsDeactivated?: number;
  sources: { displayName: string; fetched: number; error?: string }[];
};

type DocumentKind = "all" | "library" | "attachments";

function StudioPage() {
  const { can } = useAuth();
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<DocumentKind>("all");

  const portfolio = useQuery({
    queryKey: ["imported-property-portfolio", "studio"],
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
        toast.success(`${importedLabel} from Sanity Studio.`);
      }
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "The Sanity import failed."),
  });

  const properties = useMemo(() => portfolio.data?.properties ?? [], [portfolio.data?.properties]);
  const libraryDocuments = useMemo(() => portfolio.data?.documents ?? [], [portfolio.data?.documents]);
  const attachments = useMemo(
    () =>
      properties.flatMap((property) =>
        (property.documents ?? []).map((document) => ({ property, document })),
      ),
    [properties],
  );
  const propertiesWithDocuments = useMemo(
    () => new Set(attachments.map((item) => item.property.id)).size,
    [attachments],
  );

  const needle = query.trim().toLowerCase();
  const matches = (...values: (string | null | undefined)[]) =>
    !needle || values.some((value) => typeof value === "string" && value.toLowerCase().includes(needle));

  const filteredLibrary = useMemo(
    () =>
      libraryDocuments.filter((document) =>
        matches(document.title, document.description, document.doc_type, document.file_name, document.document_type),
      ),
    [libraryDocuments, needle],
  );

  const filteredAttachments = useMemo(
    () =>
      attachments.filter(({ property, document }) =>
        matches(
          property.title,
          property.location,
          property.city,
          property.country,
          property.reference_code,
          document.label,
          document.file_name,
          document.extension,
        ),
      ),
    [attachments, needle],
  );

  const groupedAttachments = useMemo(() => {
    const groups = new Map<string, { property: ImportedProperty; documents: ImportedPropertyDocument[] }>();
    for (const { property, document } of filteredAttachments) {
      const existing = groups.get(property.id);
      if (existing) existing.documents.push(document);
      else groups.set(property.id, { property, documents: [document] });
    }
    return [...groups.values()];
  }, [filteredAttachments]);

  const lastSync = useMemo(() => {
    const dates = (portfolio.data?.sources ?? [])
      .map((source) => source.last_sync_completed_at)
      .filter((value): value is string => !!value)
      .sort();
    return dates.length ? dates[dates.length - 1] : null;
  }, [portfolio.data?.sources]);
  const sourceErrors = (portfolio.data?.sources ?? []).filter((source) => source.last_error);

  return (
    <AppShell>
      <div className="space-y-5">
        <PageHeader
          title="Sanity Studio"
          description="Property documents, brochures and the document library synced from Murivest's Sanity Studio, managed here on the operations site."
          actions={
            <>
              <Button asChild variant="outline" size="sm">
                <Link to="/app/properties" search={propertySearch("portfolio")}>
                  Property portfolio
                </Link>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => portfolio.refetch()}
                disabled={portfolio.isFetching}
              >
                <RefreshCw className={`mr-1.5 size-3.5 ${portfolio.isFetching ? "animate-spin" : ""}`} />
                Refresh
              </Button>
              {can("properties.import") ? (
                <Button type="button" size="sm" onClick={() => sync.mutate()} disabled={sync.isPending}>
                  {sync.isPending ? "Importing from Sanity…" : "Import latest from Sanity"}
                </Button>
              ) : null}
            </>
          }
        />

        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard label="Synced properties" value={String(properties.length)} hint="Published Sanity property records" />
          <StatCard label="Properties with documents" value={String(propertiesWithDocuments)} hint="Listings with attached files" />
          <StatCard
            label="Property attachments"
            value={String(attachments.length)}
            hint="Brochures, business cases and floor plans"
          />
          <StatCard label="Document library" value={String(libraryDocuments.length)} hint="Standalone Sanity documents" />
        </div>

        {lastSync || sourceErrors.length ? (
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            {lastSync ? <span>Last Sanity sync: {formatDateTime(lastSync)}</span> : null}
            {sourceErrors.length ? (
              <StatusBadge tone="warning">
                {sourceErrors.length} source{sourceErrors.length === 1 ? "" : "s"} with sync warnings
              </StatusBadge>
            ) : null}
          </div>
        ) : null}

        <div className="flex flex-wrap items-center gap-2">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder="Search property, document or file…"
          />
          <div className="inline-flex rounded-md border border-border bg-muted/40 p-1" aria-label="Document type filter">
            {(
              [
                ["all", "All documents"],
                ["library", "Document library"],
                ["attachments", "Property attachments"],
              ] as const
            ).map(([value, label]) => (
              <Button
                key={value}
                type="button"
                size="sm"
                variant={kind === value ? "default" : "ghost"}
                onClick={() => setKind(value)}
              >
                {label}
              </Button>
            ))}
          </div>
        </div>

        {portfolio.isLoading ? (
          <LoadingState label="Loading Sanity property documents…" />
        ) : portfolio.isError ? (
          <EmptyState
            message="Could not load property documents from Sanity."
            hint={portfolio.error instanceof Error ? portfolio.error.message : "Try refreshing the page."}
          />
        ) : (
          <>
            {kind !== "attachments" ? (
              <Panel
                title="Document library"
                description="Standalone documents synced from Sanity's document library."
              >
                {filteredLibrary.length ? (
                  <div className="grid gap-3 md:grid-cols-2">
                    {filteredLibrary.map((document) => (
                      <div
                        key={document.id}
                        className="flex items-start justify-between gap-3 rounded-sm border border-border/70 p-3"
                      >
                        <div className="min-w-0">
                          <div className="flex items-start gap-2">
                            <FileText className="mt-0.5 size-4 shrink-0 text-primary" />
                            <div className="min-w-0">
                              <p className="text-sm font-medium text-foreground">{document.title}</p>
                              <p className="mt-0.5 text-xs text-muted-foreground">
                                {[
                                  document.doc_type ? label(document.doc_type) : label(document.document_type),
                                  document.file_extension?.toUpperCase(),
                                  document.file_size ? formatFileSize(document.file_size) : null,
                                  document.publish_date ? formatDateTime(document.publish_date) : null,
                                ]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </p>
                            </div>
                          </div>
                          {document.description ? (
                            <p className="mt-2 text-xs leading-5 text-muted-foreground">{document.description}</p>
                          ) : null}
                          <p className="mt-2 text-xs text-muted-foreground">
                            Source: {document.source?.display_name || "Configured Sanity project"}
                          </p>
                        </div>
                        {document.file_url ? (
                          <Button asChild size="sm" variant="outline">
                            <a href={document.file_url} target="_blank" rel="noopener noreferrer">
                              Open
                            </a>
                          </Button>
                        ) : (
                          <span className="shrink-0 text-xs text-muted-foreground">No file</span>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <EmptyState
                    message={needle ? "No document-library files match your search." : "No document-library files synced yet."}
                    hint="Files synced from Sanity's document library appear here after an import."
                  />
                )}
              </Panel>
            ) : null}

            {kind !== "library" ? (
              <Panel
                title="Property documents"
                description="Brochures, business cases, floor plans and linked documents attached to synced listings."
              >
                {groupedAttachments.length ? (
                  <div className="space-y-3">
                    {groupedAttachments.map(({ property, documents }) => (
                      <div key={property.id} className="rounded-sm border border-border/70 p-3">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-medium text-foreground">{property.title}</p>
                            <p className="mt-0.5 text-xs text-muted-foreground">
                              {[
                                property.location || [property.city, property.country].filter(Boolean).join(", "),
                                property.asset_class ? label(property.asset_class) : null,
                                property.document_type,
                              ]
                                .filter(Boolean)
                                .join(" · ")}
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <StatusBadge tone={statusTone(property.status ?? "")}>
                              {label(property.status || "unlisted")}
                            </StatusBadge>
                            <Button asChild size="sm" variant="outline">
                              <Link to="/app/properties/imported/$importId" params={{ importId: property.id }}>
                                View listing
                              </Link>
                            </Button>
                          </div>
                        </div>
                        <div className="mt-3 grid gap-2 sm:grid-cols-2">
                          {documents.map((document, index) => (
                            <div
                              key={`${document.url}-${index}`}
                              className="flex items-start justify-between gap-3 rounded-sm border border-border/60 bg-muted/20 p-2.5"
                            >
                              <div className="min-w-0">
                                <p className="flex items-center gap-1.5 text-sm font-medium text-foreground">
                                  <FileText className="size-3.5 shrink-0 text-primary" />
                                  {document.label}
                                </p>
                                <p className="mt-0.5 break-all text-xs text-muted-foreground">
                                  {[
                                    document.file_name,
                                    document.extension?.toUpperCase(),
                                    document.size ? formatFileSize(document.size) : null,
                                  ]
                                    .filter(Boolean)
                                    .join(" · ")}
                                </p>
                              </div>
                              <a
                                href={document.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="shrink-0 text-xs font-medium text-primary hover:underline"
                              >
                                Open
                              </a>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <EmptyState
                    message={
                      needle
                        ? "No attached property documents match your search."
                        : "No property documents have been synced yet."
                    }
                    hint="Run Import latest from Sanity to refresh property documents from the configured Sanity projects."
                  />
                )}
              </Panel>
            ) : null}
          </>
        )}

        <p className="text-xs text-muted-foreground">
          Documents are read-only here and stay in sync with the source Sanity projects.
        </p>
      </div>
    </AppShell>
  );
}

function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10240 ? 1 : 0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function label(value: string): string {
  return value.replace(/[_-]+/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}
