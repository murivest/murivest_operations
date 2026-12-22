import { createClient } from "@sanity/client";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ApiError } from "./request-auth.server";
import { SANITY_PROPERTY_SCHEMAS } from "@/sanity/schemaTypes/portfolio";

const COUNTRY_TYPES = ["property", "ukProperty", "uaeProperty", "sgProperty", "usProperty"];
const CORE_TYPES = ["opportunity", ...COUNTRY_TYPES];
const AUCTION_TYPES = ["auctionProperty"];

const PROPERTY_PROJECTION = `
  _id,
  _type,
  _createdAt,
  _updatedAt,
  title,
  "slug": slug.current,
  status,
  listingType,
  accessTier,
  country,
  market,
  region,
  location,
  assetClass,
  assetType,
  geography,
  dealStructure,
  indicativePrice,
  investmentSizeMin,
  investmentSizeMax,
  financials,
  leaseProfile,
  facts,
  conditionsOfSale{
    jurisdiction,
    summaryPoints,
    depositPercent,
    depositDue,
    depositPaymentMethod,
    depositPayee,
    balanceDays,
    buyersPremium,
    documentLabel
  },
  coordinates,
  summary,
  description,
  investmentRationale,
  keyRisks,
  keyHighlights,
  guidePrice,
  reservePrice,
  yield,
  auctionDate,
  auctionHouse,
  sellingParty,
  legalPackAvailable,
  referenceCode,
  tenure,
  size,
  viewingDetails,
  isNewListing,
  featured,
  published,
  publishDate,
  publishedAt,
  publicDetailUrl,
  auctionUrl,
  sanityProjectId,
  sanityDataset,
  "linkedOpportunity": linkedOpportunity->{_id, title},
  "mainImage": mainImage{_key, alt, asset->{_id, url}},
  "gallery": gallery[]{_key, alt, asset->{_id, url}},
  "images": images[]{_key, alt, asset->{_id, url}}
`;

type SourceConfig = {
  sourceKey: string;
  displayName: string;
  projectId: string;
  dataset: string;
  token?: string | undefined;
  documentTypes: string[];
};

export type PropertySyncSummary = {
  runId: string | null;
  status: "completed" | "completed_with_errors" | "failed";
  fetched: number;
  upserted: number;
  deactivated: number;
  sources: { sourceKey: string; displayName: string; fetched: number; error?: string }[];
};

export async function synchronisePropertyPortfolio(
  admin: SupabaseClient,
  requestedBy: string,
): Promise<PropertySyncSummary> {
  if (!(await hasPermission(admin, requestedBy, "properties.import"))) {
    throw new ApiError(403, "Your role cannot synchronise the property portfolio.");
  }
  const sources = configuredSources();
  if (sources.length === 0) throw new ApiError(503, "No Sanity property projects are configured.");

  const { data: run } = await admin
    .from("property_import_runs")
    .insert({ requested_by: requestedBy, status: "running" })
    .select("id")
    .single();
  const summary: PropertySyncSummary = {
    runId: run?.id ?? null,
    status: "completed",
    fetched: 0,
    upserted: 0,
    deactivated: 0,
    sources: [],
  };

  for (const source of sources) {
    let sourceId: string | null = null;
    try {
      const { data: sourceRow, error: sourceError } = await admin
        .from("sanity_property_sources")
        .upsert({
          source_key: source.sourceKey,
          display_name: source.displayName,
          project_id: source.projectId,
          dataset: source.dataset,
          is_active: true,
          last_sync_started_at: new Date().toISOString(),
          last_error: null,
        }, { onConflict: "source_key" })
        .select("id")
        .single();
      if (sourceError || !sourceRow) throw new Error("Could not register the property source.");
      sourceId = sourceRow.id;

      const client = createClient({
        projectId: source.projectId,
        dataset: source.dataset,
        apiVersion: process.env['SANITY_API_VERSION'] || "2026-11-16",
        ...(source.token ? { token: source.token } : {}),
        useCdn: false,
        perspective: "published",
      });
      const query = `*[_type in $types && !(_id in path("drafts.**"))]{${PROPERTY_PROJECTION}}`;
      const documents = await client.fetch<Record<string, unknown>[]>(query, { types: source.documentTypes });
      const rows = documents.map((document) => normaliseDocument(document, source, sourceId!));
      summary.fetched += rows.length;

      for (let index = 0; index < rows.length; index += 100) {
        const chunk = rows.slice(index, index + 100);
        const { error } = await admin
          .from("imported_properties")
          .upsert(chunk, { onConflict: "project_id,dataset,document_type,document_id" });
        if (error) throw new Error(error.message);
      }
      summary.upserted += rows.length;

      const currentKeys = new Set(rows.map((row) => `${row['project_id']}:${row['dataset']}:${row['document_type']}:${row['document_id']}`));
      const { data: existing } = await admin
        .from("imported_properties")
        .select("id, project_id, dataset, document_type, document_id")
        .eq("source_id", sourceId)
        .eq("is_active", true);
      const staleIds = (existing ?? [])
        .filter((row) => !currentKeys.has(`${row['project_id']}:${row['dataset']}:${row['document_type']}:${row['document_id']}`))
        .map((row) => row['id']);
      for (let index = 0; index < staleIds.length; index += 500) {
        const { error } = await admin
          .from("imported_properties")
          .update({ is_active: false })
          .in("id", staleIds.slice(index, index + 500));
        if (error) throw new Error(error.message);
      }
      summary.deactivated += staleIds.length;
      await admin.from("sanity_property_sources").update({
        last_sync_completed_at: new Date().toISOString(),
        last_error: null,
      }).eq("id", sourceId);
      summary.sources.push({ sourceKey: source.sourceKey, displayName: source.displayName, fetched: rows.length });
    } catch (error) {
      const message = error instanceof Error ? error.message.slice(0, 500) : "Property source import failed.";
      summary.status = "completed_with_errors";
      summary.sources.push({ sourceKey: source.sourceKey, displayName: source.displayName, fetched: 0, error: message });
      if (sourceId) {
        await admin.from("sanity_property_sources").update({ last_error: message }).eq("id", sourceId);
      }
    }
  }

  if (summary.upserted === 0 && summary.sources.every((source) => source.error)) {
    summary.status = "failed";
  }
  if (run?.id) {
    await admin.from("property_import_runs").update({
      status: summary.status,
      fetched_count: summary.fetched,
      upserted_count: summary.upserted,
      deactivated_count: summary.deactivated,
      errors: summary.sources.filter((source) => source.error).map((source) => ({
        source_key: source.sourceKey,
        error: source.error,
      })),
      completed_at: new Date().toISOString(),
    }).eq("id", run.id);
  }
  return summary;
}

function configuredSources(): SourceConfig[] {
  const sources: SourceConfig[] = [];
  if (process.env['SANITY_PROJECT_ID']) {
    sources.push({
      sourceKey: "central-portfolio",
      displayName: "Central portfolio",
      projectId: process.env['SANITY_PROJECT_ID'],
      dataset: process.env['SANITY_DATASET'] || "production",
      token: process.env['SANITY_API_READ_TOKEN'],
      documentTypes: CORE_TYPES,
    });
  }
  if (process.env['SANITY_LISTINGS_PROJECT_ID']) {
    sources.push({
      sourceKey: "country-portfolio",
      displayName: "Country listings",
      projectId: process.env['SANITY_LISTINGS_PROJECT_ID'],
      dataset: process.env['SANITY_LISTINGS_DATASET'] || "production",
      token: process.env['SANITY_LISTINGS_READ_TOKEN'],
      documentTypes: COUNTRY_TYPES,
    });
  }
  if (process.env['SANITY_AUCTION_PROJECT_ID']) {
    sources.push({
      sourceKey: "auction-portfolio",
      displayName: "Auction listings",
      projectId: process.env['SANITY_AUCTION_PROJECT_ID'],
      dataset: process.env['SANITY_AUCTION_DATASET'] || "production",
      token: process.env['SANITY_AUCTION_READ_TOKEN'],
      documentTypes: AUCTION_TYPES,
    });
  }

  // Additional projects use an internal, non-marketplace source key declared in
  // SANITY_PROPERTY_SOURCES_JSON. No tokens are returned to the client.
  const extra = process.env['SANITY_PROPERTY_SOURCES_JSON'];
  if (extra) {
    try {
      const parsed = JSON.parse(extra) as unknown;
      if (!Array.isArray(parsed)) throw new Error("Expected an array");
      for (const [index, entry] of parsed.entries()) {
        const value = asRecord(entry);
        const projectId = asString(value.projectId);
        const sourceKey = asString(value.sourceKey) || `additional-portfolio-${index + 1}`;
        if (!projectId) continue;
        sources.push({
          sourceKey,
          displayName: asString(value.displayName) || `Additional portfolio ${index + 1}`,
          projectId,
          dataset: asString(value.dataset) || "production",
          token: asString(value['token']) ?? undefined,
          documentTypes: parseDocumentTypes(value.documentTypes),
        });
      }
    } catch {
      throw new ApiError(503, "Additional Sanity property sources are not configured correctly.");
    }
  }

  const unique = new Map<string, SourceConfig>();
  for (const source of sources) {
    if (!unique.has(`${source.projectId}:${source.dataset}:${source.documentTypes.join(",")}`)) {
      unique.set(`${source.projectId}:${source.dataset}:${source.documentTypes.join(",")}`, source);
    }
  }
  return [...unique.values()];
}

function parseDocumentTypes(value: unknown): string[] {
  if (!Array.isArray(value)) return [...SANITY_PROPERTY_SCHEMAS];
  const allowed = new Set<string>(SANITY_PROPERTY_SCHEMAS);
  const types = value.filter((item): item is string => typeof item === "string" && allowed.has(item));
  return types.length ? types : [...SANITY_PROPERTY_SCHEMAS];
}

async function hasPermission(admin: SupabaseClient, userId: string, permission: string): Promise<boolean> {
  const { data } = await admin.rpc("has_permission", { _user_id: userId, _permission: permission });
  return data === true;
}

function normaliseDocument(
  document: any,
  source: SourceConfig,
  sourceId: string,
): Record<string, unknown> {
  const geography = asRecord(document.geography);
  const indicativePrice = asRecord(document.indicativePrice);
  const facts = asRecord(document.facts);
  const documentType = asString(document._type) || "opportunity";
  const mainImage = normaliseImage(asRecord(document.mainImage));
  const gallery = asArray(document.gallery).map((item) => normaliseImage(asRecord(item)));
  const images = asArray(document.images).map((item) => normaliseImage(asRecord(item)));
  const allImages = (documentType === "auctionProperty" ? [mainImage, ...gallery] : images).filter(
    (image): image is { url: string; alt?: string | null; key?: string } => !!image,
  );
  const country = normaliseCountry(
    asString(document.country) || asString(geography.country) || asString(document.market) || countryFromType(documentType),
  );
  const city = asString(geography.city);
  const district = asString(geography.district) || asString(document.region);
  const attribution = documentType === "auctionProperty"
    ? {
        selling_party: asString(document.sellingParty),
        auction_house: asString(document.auctionHouse),
        viewing_details: asString(document.viewingDetails),
      }
    : {
        linked_opportunity: asString(asRecord(document.linkedOpportunity).title),
      };

  return {
    source_id: sourceId,
    project_id: source.projectId,
    dataset: source.dataset,
    document_id: asString(document._id),
    document_type: documentType,
    slug: asString(document.slug),
    title: asString(document.title) || "Untitled property",
    status: asString(document.status),
    listing_type: asString(document.listingType) || (documentType === "auctionProperty" ? "auction" : "available_by_country"),
    access_tier: asString(document.accessTier),
    country,
    region: asString(document.region),
    city,
    district,
    location: asString(document.location) || [district, city, country].filter(Boolean).join(", ") || null,
    asset_class: asString(document.assetClass) || asString(document.assetType),
    deal_structure: asString(document.dealStructure),
    summary: asString(document.summary),
    description: sanitiseJson(document.description),
    investment_rationale: sanitiseJson(document.investmentRationale),
    key_risks: stringArray(document.keyRisks),
    key_highlights: stringArray(document.keyHighlights),
    price_amount: asNumber(indicativePrice.amount) ?? asNumber(facts.price),
    price_currency: asString(indicativePrice.currency) || asString(facts.currency),
    price_basis: asString(indicativePrice.basis),
    guide_price: asString(document.guidePrice),
    reserve_price: asString(document.reservePrice),
    investment_size_min: asNumber(document.investmentSizeMin),
    investment_size_max: asNumber(document.investmentSizeMax),
    financials: sanitiseJson(document.financials) || {},
    lease_profile: sanitiseJson(document.leaseProfile) || [],
    facts: sanitiseJson(document.facts) || {},
    conditions_of_sale: sanitiseJson(document.conditionsOfSale) || {},
    coordinates: sanitiseJson(document.coordinates),
    images: allImages,
    attribution,
    public_detail_url: validHttpUrl(document.publicDetailUrl),
    auction_url: validHttpUrl(document.auctionUrl),
    auction_date: asString(document.auctionDate),
    reference_code: asString(document.referenceCode),
    tenure: asString(document.tenure) || asString(facts.tenure),
    size_text: asString(document.size) || displaySize(facts),
    published: typeof document.published === "boolean" ? document.published : null,
    featured: document.featured === true,
    published_at: asString(document.publishedAt) || asString(document.publishDate),
    remote_created_at: asString(document._createdAt),
    remote_updated_at: asString(document._updatedAt),
    synced_at: new Date().toISOString(),
    is_active: true,
  };
}

function normaliseImage(image: any): { url: string; alt?: string | null; key?: string } | null {
  const url = validHttpUrl(asRecord(image.asset).url);
  if (!url) return null;
  return { url, alt: asString(image.alt), ...(asString(image._key) ? { key: asString(image._key)! } : {}) };
}

function validHttpUrl(value: unknown): string | null {
  const text = asString(value);
  if (!text) return null;
  try {
    const url = new URL(text);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

function normaliseCountry(value: string | null): string | null {
  if (!value) return null;
  const labels: Record<string, string> = {
    kenya: "Kenya",
    uk: "United Kingdom",
    uae: "United Arab Emirates",
    singapore: "Singapore",
    us: "United States",
  };
  return labels[value.toLowerCase()] || value;
}

function countryFromType(type: string): string | null {
  return {
    property: "Kenya",
    ukProperty: "United Kingdom",
    uaeProperty: "United Arab Emirates",
    sgProperty: "Singapore",
    usProperty: "United States",
    auctionProperty: null,
    opportunity: null,
  }[type] ?? null;
}

function displaySize(facts: any): string | null {
  const building = asNumber(facts.buildingSf);
  const lot = asNumber(facts.lotSizeAc);
  if (building !== null) return `${building.toLocaleString("en-US")} sq ft`;
  if (lot !== null) return `${lot.toLocaleString("en-US")} acres`;
  return null;
}

function stringArray(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  return value.filter((item): item is string => typeof item === "string");
}

function sanitiseJson(value: unknown): unknown {
  return value === undefined ? null : value;
}

function asRecord(value: unknown): any {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, any>)
    : {};
}
function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}
function asString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}
function asNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}
