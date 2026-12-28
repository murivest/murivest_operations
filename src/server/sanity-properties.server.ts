import { createClient } from "@sanity/client";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ApiError } from "./request-auth.server";
import { SANITY_PROPERTY_SCHEMAS } from "@/sanity/schemaTypes/portfolio";

const COUNTRY_TYPES = ["property", "ukProperty", "uaeProperty", "sgProperty", "usProperty"];
const CORE_TYPES = ["opportunity", ...COUNTRY_TYPES];
const AUCTION_TYPES = ["auctionProperty"];
const STANDALONE_DOCUMENT_TYPES = ["documentAsset", "document"];

const FILE_FIELDS: { field: string; label: string }[] = [
  { field: "brochure", label: "Brochure" },
  { field: "businessCase", label: "Business case" },
  { field: "brochureFile", label: "Brochure" },
  { field: "floorPlan", label: "Floor plan" },
];

const FILE_PROJECTION = `_type, asset->{_id, url, originalFilename, extension, size, mimeType}`;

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
  state,
  emirate,
  community,
  submarket,
  district,
  city,
  address,
  location,
  zipCode,
  assetClass,
  assetType,
  propertyType,
  type,
  category,
  dealStructure,
  geography,
  indicativePrice,
  askingPrice,
  price,
  priceEur,
  priceGbp,
  priceKsh,
  priceSgd,
  priceUsd,
  priceAed,
  currency,
  prices[]{_key, amount, currency, label},
  investmentSizeMin,
  investmentSizeMax,
  financials,
  investment,
  investmentMetrics,
  annualYield,
  yield,
  occupancyRate,
  occupancy,
  roi,
  capRate,
  grossRentalYield,
  noi,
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
  subtitle,
  descriptionShort,
  description,
  investmentRationale,
  keyRisks,
  keyHighlights,
  features,
  highlights,
  details[]{_key, _type, label, name, title, value},
  guidePrice,
  reservePrice,
  expectedPrice,
  auctionDate,
  auctionHouse,
  sellingParty,
  legalPackAvailable,
  referenceCode,
  tenure,
  landTenure,
  buildingName,
  industrialType,
  buildingGrade,
  gradeClassification,
  greenMarkLevel,
  size,
  squareFootage,
  sqft,
  sizeSqft,
  grossFloorArea,
  siteArea,
  totalArea,
  netLettableArea,
  floors,
  floorCount,
  yearBuilt,
  bedrooms,
  bathrooms,
  parkingSpaces,
  floor,
  developer,
  developmentName,
  paymentPlan,
  serviceCharge,
  completionDate,
  monthlyRent,
  annualRent,
  majorRefurbishment,
  postcode,
  regulatoryNote,
  viewingDetails,
  isNewListing,
  featured,
  isFeatured,
  isExclusive,
  isOffMarket,
  published,
  publishDate,
  publishedAt,
  publicDetailUrl,
  auctionUrl,
  sanityProjectId,
  sanityDataset,
  "linkedOpportunity": linkedOpportunity->{_id, title},
  broker{name, email, phone, title, photo{alt, asset->{url}}},
  agent{name, email, phone, title, photo{alt, asset->{url}}},
  "mainImage": mainImage{_key, alt, asset->{_id, url}},
  "coverImage": coverImage{_key, alt, asset->{_id, url}},
  "gallery": gallery[]{_key, alt, asset->{_id, url}},
  "images": images[]{_key, alt, asset->{_id, url}},
  brochure{${FILE_PROJECTION}},
  businessCase{${FILE_PROJECTION}},
  brochureFile{${FILE_PROJECTION}},
  floorPlan{${FILE_PROJECTION}},
  "linkedDocuments": documents[]->{
    _id,
    _type,
    title,
    docType,
    accessTier,
    downloadable,
    file{${FILE_PROJECTION}}
  },
  "documentRefs": documents[]{
    _key,
    _type,
    _ref,
    title,
    label,
    docType,
    file{${FILE_PROJECTION}}
  }
`;

const DOCUMENT_PROJECTION = `
  _id,
  _type,
  _createdAt,
  _updatedAt,
  title,
  docType,
  accessTier,
  description,
  downloadable,
  published,
  publishDate,
  "slug": slug.current,
  "linkedOpportunityId": linkedOpportunity->_id,
  file{${FILE_PROJECTION}}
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
  documentsUpserted: number;
  documentsDeactivated: number;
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
    documentsUpserted: 0,
    documentsDeactivated: 0,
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

      let documentError: string | undefined;
      try {
        const documentQuery = `*[_type in $types && !(_id in path("drafts.**"))]{${DOCUMENT_PROJECTION}}`;
        const sourceDocuments = await client.fetch<Record<string, unknown>[]>(documentQuery, { types: STANDALONE_DOCUMENT_TYPES });
        const documentRows = sourceDocuments
          .map((document) => normaliseStandaloneDocument(document, source, sourceId!))
          .filter((row) => !!row['document_id']);
        for (let index = 0; index < documentRows.length; index += 100) {
          const chunk = documentRows.slice(index, index + 100);
          const { error } = await admin
            .from("imported_property_documents")
            .upsert(chunk, { onConflict: "project_id,dataset,document_type,document_id" });
          if (error) throw new Error(error.message);
        }
        summary.documentsUpserted += documentRows.length;

        const currentDocumentKeys = new Set(
          documentRows.map((row) => `${row['project_id']}:${row['dataset']}:${row['document_type']}:${row['document_id']}`),
        );
        const { data: existingDocuments } = await admin
          .from("imported_property_documents")
          .select("id, project_id, dataset, document_type, document_id")
          .eq("source_id", sourceId)
          .eq("is_active", true);
        const staleDocumentIds = (existingDocuments ?? [])
          .filter((row) => !currentDocumentKeys.has(`${row['project_id']}:${row['dataset']}:${row['document_type']}:${row['document_id']}`))
          .map((row) => row['id']);
        for (let index = 0; index < staleDocumentIds.length; index += 500) {
          const { error } = await admin
            .from("imported_property_documents")
            .update({ is_active: false })
            .in("id", staleDocumentIds.slice(index, index + 500));
          if (error) throw new Error(error.message);
        }
        summary.documentsDeactivated += staleDocumentIds.length;
      } catch (error) {
        documentError = error instanceof Error ? error.message.slice(0, 400) : "Document import failed.";
        summary.status = "completed_with_errors";
      }

      await admin.from("sanity_property_sources").update({
        last_sync_completed_at: new Date().toISOString(),
        last_error: documentError ? `Documents: ${documentError}` : null,
      }).eq("id", sourceId);
      summary.sources.push({
        sourceKey: source.sourceKey,
        displayName: source.displayName,
        fetched: rows.length,
        ...(documentError ? { error: `Document sync failed: ${documentError}` } : {}),
      });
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
  // Resolve the staff role/permission directly with the service client; the
  // has_permission() RPC is only granted to the authenticated role and would
  // return a permission error when called from the server.
  const [{ data: profile }, { data: roleRows }] = await Promise.all([
    admin.from("profiles").select("id, active").eq("id", userId).maybeSingle(),
    admin.from("user_roles").select("role").eq("user_id", userId).limit(1),
  ]);
  const role = roleRows?.[0]?.role as string | undefined;
  if (!profile?.active || !role) return false;
  const { data: permissionRow, error } = await admin
    .from("role_permissions")
    .select("permission")
    .eq("role", role)
    .eq("permission", permission)
    .maybeSingle();
  if (error) return false;
  return !!permissionRow;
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
  const rawListingType = asString(document.listingType);
  const rawStatus = asString(document.status);
  const isAuction = documentType === "auctionProperty"
    || /auction/i.test(rawListingType || "")
    || /auction/i.test(rawStatus || "");
  const isOffMarket = document.isOffMarket === true
    || /off[\s_-]?market/i.test(rawListingType || "")
    || /off[\s_-]?market/i.test(rawStatus || "");
  const listingType = isAuction
    ? "auction"
    : isOffMarket
      ? "off_market"
      : documentType === "opportunity"
        ? (rawListingType || "available_by_country")
        : "available_by_country";
  const status = rawStatus || (isOffMarket ? "off_market" : null);
  const country = normaliseCountry(
    asString(document.country) || asString(geography.country) || asString(document.market) || countryFromType(documentType),
  );
  const city = asString(geography.city) || asString(document.city) || asString(document.emirate) || asString(document.community);
  const region = asString(document.region) || asString(document.state) || asString(document.emirate) || asString(document.district) || asString(document.community);
  const district = asString(geography.district) || asString(document.region) || asString(document.district) || asString(document.community) || asString(document.submarket);
  const location = asString(document.location)
    || asString(document.address)
    || [district, city, country].filter(Boolean).join(", ")
    || null;
  const assetClass = asString(document.assetClass)
    || asString(document.assetType)
    || asString(document.propertyType)
    || asString(document.type)
    || asString(document.category);
  const price = resolvePrice(document, documentType, country, indicativePrice, facts);
  const allImages = collectImages(document);
  const documents = collectDocuments(document);
  const description = normaliseRichText(document.description)
    ?? normaliseRichText(document.descriptionShort)
    ?? normaliseRichText(document.investmentRationale)
    ?? normaliseRichText(document.summary);
  const highlights = uniqueStrings([
    ...(stringArray(document.keyHighlights) ?? []),
    ...(stringArray(document.features) ?? []),
    ...(stringArray(document.highlights) ?? []),
  ]);
  const risks = stringArray(document.keyRisks);
  const tenure = asString(document.tenure) || asString(facts.tenure) || asString(document.landTenure);
  const sizeText = asString(document.size)
    || normaliseSizeText(asString(document.squareFootage))
    || normaliseSizeText(asString(document.sqft), "sq ft")
    || normaliseSizeText(asString(document.sizeSqft), "sq ft")
    || (asNumber(document.grossFloorArea) !== null ? `${formatNumberText(asNumber(document.grossFloorArea)!)} sq ft` : null)
    || (asNumber(document.siteArea) !== null ? `${formatNumberText(asNumber(document.siteArea)!)} sq ft` : null)
    || displaySize(facts);
  const broker = normaliseContact(document.broker || document.agent);
  const developer = asString(document.developer);
  const linkedOpportunity = asString(asRecord(document.linkedOpportunity).title);
  const attribution = documentType === "auctionProperty"
    ? {
        selling_party: asString(document.sellingParty),
        auction_house: asString(document.auctionHouse),
        viewing_details: asString(document.viewingDetails),
        ...(broker ? { broker } : {}),
      }
    : {
        linked_opportunity: linkedOpportunity,
        ...(broker ? { broker } : {}),
        ...(developer ? { developer } : {}),
      };

  return {
    source_id: sourceId,
    project_id: source.projectId,
    dataset: source.dataset,
    document_id: asString(document._id),
    document_type: documentType,
    slug: asString(document.slug),
    title: asString(document.title) || "Untitled property",
    status,
    listing_type: listingType,
    access_tier: asString(document.accessTier),
    country,
    region,
    city,
    district,
    location,
    asset_class: assetClass,
    deal_structure: asString(document.dealStructure),
    summary: asString(document.summary) || asString(document.subtitle) || asString(document.descriptionShort),
    description: sanitiseJson(description),
    investment_rationale: sanitiseJson(normaliseRichText(document.investmentRationale)),
    key_risks: risks,
    key_highlights: highlights.length ? highlights : null,
    price_amount: price.amount,
    price_currency: price.currency,
    price_basis: price.basis,
    guide_price: textValue(document.guidePrice),
    reserve_price: textValue(document.reservePrice),
    investment_size_min: asNumber(document.investmentSizeMin),
    investment_size_max: asNumber(document.investmentSizeMax),
    financials: normaliseFinancials(document, facts, price.currency),
    lease_profile: sanitiseJson(document.leaseProfile) || [],
    facts: normaliseFacts(document, facts),
    conditions_of_sale: sanitiseJson(document.conditionsOfSale) || {},
    coordinates: sanitiseJson(document.coordinates),
    images: allImages,
    documents,
    attribution,
    public_detail_url: validHttpUrl(document.publicDetailUrl),
    auction_url: validHttpUrl(document.auctionUrl),
    auction_date: asString(document.auctionDate),
    reference_code: asString(document.referenceCode),
    tenure,
    size_text: sizeText,
    published: typeof document.published === "boolean" ? document.published : null,
    featured: document.featured === true || document.isFeatured === true || document.isExclusive === true,
    published_at: asString(document.publishedAt) || asString(document.publishDate),
    remote_created_at: asString(document._createdAt),
    remote_updated_at: asString(document._updatedAt),
    synced_at: new Date().toISOString(),
    is_active: true,
  };
}

function normaliseStandaloneDocument(
  document: any,
  source: SourceConfig,
  sourceId: string,
): Record<string, unknown> {
  const file = normaliseFile(document.file, "Document", "file");
  return {
    source_id: sourceId,
    project_id: source.projectId,
    dataset: source.dataset,
    document_id: asString(document._id) || "",
    document_type: asString(document._type) || "documentAsset",
    title: asString(document.title) || file?.file_name || "Untitled document",
    doc_type: asString(document.docType),
    description: asString(document.description),
    access_tier: asString(document.accessTier),
    file_url: file?.url ?? null,
    file_name: file?.file_name ?? null,
    file_extension: file?.extension ?? null,
    file_size: file?.size ?? null,
    mime_type: file?.mime_type ?? null,
    downloadable: typeof document.downloadable === "boolean" ? document.downloadable : null,
    published: typeof document.published === "boolean" ? document.published : null,
    publish_date: asString(document.publishDate) || asString(document.publishedAt),
    linked_property_document_id: asString(document.linkedOpportunityId),
    synced_at: new Date().toISOString(),
    is_active: true,
  };
}

type NormalisedFile = {
  label: string;
  url: string;
  file_name: string | null;
  extension: string | null;
  mime_type: string | null;
  size: number | null;
  source_field: string;
};

function collectDocuments(document: any): (NormalisedFile & { document_id?: string | null })[] {
  const documents: (NormalisedFile & { document_id?: string | null })[] = [];
  const seen = new Set<string>();
  const push = (value: unknown, label: string, sourceField: string, documentId?: string | null) => {
    const file = normaliseFile(value, label, sourceField);
    if (!file || seen.has(file.url)) return;
    seen.add(file.url);
    documents.push({ ...file, ...(documentId ? { document_id: documentId } : {}) });
  };

  for (const field of FILE_FIELDS) push(document[field.field], field.label, field.field);

  for (const item of asArray(document.linkedDocuments)) {
    const linked = asRecord(item);
    if (!Object.keys(linked).length) continue;
    const label = asString(linked.title) || labelFromDocType(asString(linked.docType)) || "Document";
    push(linked.file, label, "documents", asString(linked._id));
  }

  for (const item of asArray(document.documentRefs)) {
    const ref = asRecord(item);
    if (asString(ref._type) === "reference") continue;
    const label = asString(ref.title) || asString(ref.label) || asString(ref.docType) || "Document";
    push(ref.file ?? ref, label, "documents", asString(ref._id));
  }

  return documents;
}

function normaliseFile(value: unknown, label: string, sourceField: string): NormalisedFile | null {
  const file = asRecord(value);
  const asset = asRecord(file.asset);
  const url = validHttpUrl(asset.url) || validHttpUrl(file.url);
  if (!url) return null;
  const rawName = asString(asset.originalFilename)
    || asString(file.originalFilename)
    || asString(file.filename)
    || asString(file.name);
  const fileName = rawName || fileNameFromUrl(url);
  const extension = normaliseExtension(
    asString(asset.extension) || extensionFromName(fileName) || extensionFromUrl(url),
  );
  const mimeType = asString(asset.mimeType) || asString(file.mimeType) || mimeFromExtension(extension);
  const size = asNumber(asset.size) ?? asNumber(file.size);
  return {
    label,
    url,
    file_name: fileName,
    extension,
    mime_type: mimeType,
    size,
    source_field: sourceField,
  };
}

function collectImages(document: any): { url: string; alt?: string | null; key?: string }[] {
  const candidates = [
    document.mainImage,
    document.coverImage,
    ...asArray(document.images),
    ...asArray(document.gallery),
  ];
  const seen = new Set<string>();
  const images: { url: string; alt?: string | null; key?: string }[] = [];
  for (const candidate of candidates) {
    const image = normaliseImage(asRecord(candidate));
    if (!image || seen.has(image.url)) continue;
    seen.add(image.url);
    images.push(image);
  }
  return images;
}

function normaliseImage(image: any): { url: string; alt?: string | null; key?: string } | null {
  const url = validHttpUrl(asRecord(image.asset).url);
  if (!url) return null;
  return { url, alt: asString(image.alt), ...(asString(image._key) ? { key: asString(image._key)! } : {}) };
}

function resolvePrice(
  document: any,
  documentType: string,
  country: string | null,
  indicativePrice: Record<string, any>,
  facts: Record<string, any>,
): { amount: number | null; currency: string | null; basis: string | null } {
  const fallbackCurrency = defaultCurrency(documentType, country, facts);
  const indicativeAmount = asNumber(indicativePrice['amount']);
  if (indicativeAmount !== null) {
    return {
      amount: indicativeAmount,
      currency: asString(indicativePrice['currency']) || fallbackCurrency,
      basis: asString(indicativePrice['basis']),
    };
  }

  let basisOnly: string | null = null;
  let currencyOnly: string | null = null;
  for (const entry of asArray(document.prices)) {
    const row = asRecord(entry);
    const amount = asNumber(row.amount);
    const label = asString(row.label) || asString(row.basis);
    if (amount === null) {
      if (!basisOnly && label) basisOnly = label;
      if (!currencyOnly) currencyOnly = asString(row.currency);
      continue;
    }
    return {
      amount,
      currency: asString(row.currency) || fallbackCurrency,
      basis: label,
    };
  }

  let noteOnly: string | null = null;
  const noteFrom = (raw: string | null) => {
    if (!raw) return null;
    return /application|terms|contact|enquir|rent|poa/i.test(raw) ? raw : null;
  };

  for (const field of preferredPriceFields(documentType)) {
    const raw = asString(document[field]);
    const parsed = parseMoney(document[field]);
    if (parsed.amount === null) {
      if (!noteOnly) noteOnly = noteFrom(raw);
      continue;
    }
    return {
      amount: parsed.amount,
      currency: parsed.currency || fallbackCurrency,
      basis: null,
    };
  }

  for (const field of ["price", "priceKsh", "priceUsd", "priceGbp", "priceAed", "priceSgd", "priceEur", "askingPrice", "expectedPrice"]) {
    const raw = asString(document[field]);
    const parsed = parseMoney(document[field]);
    if (parsed.amount === null) {
      if (!noteOnly) noteOnly = noteFrom(raw);
      continue;
    }
    return {
      amount: parsed.amount,
      currency: parsed.currency || fallbackCurrency,
      basis: null,
    };
  }

  const factsPrice = asNumber(facts['price']);
  if (factsPrice !== null) {
    return {
      amount: factsPrice,
      currency: asString(facts['currency']) || fallbackCurrency,
      basis: null,
    };
  }

  const guide = parseMoney(document.guidePrice);
  if (guide.amount !== null) {
    return { amount: guide.amount, currency: guide.currency || fallbackCurrency, basis: "Guide price" };
  }
  const reserve = parseMoney(document.reservePrice);
  if (reserve.amount !== null) {
    return { amount: reserve.amount, currency: reserve.currency || fallbackCurrency, basis: "Reserve price" };
  }

  return {
    amount: null,
    currency: currencyOnly || fallbackCurrency,
    basis: basisOnly || noteOnly,
  };
}

function preferredPriceFields(documentType: string): string[] {
  switch (documentType) {
    case "uaeProperty":
      return ["priceAed", "priceUsd", "priceGbp", "priceKsh", "price"];
    case "ukProperty":
      return ["priceGbp", "price"];
    case "usProperty":
      return ["priceUsd", "price"];
    case "sgProperty":
      return ["priceSgd", "price"];
    case "property":
      return ["priceKsh", "price"];
    case "opportunity":
      return ["price", "priceKsh", "priceUsd", "priceGbp", "priceAed", "priceSgd"];
    default:
      return [];
  }
}

function parseMoney(value: unknown): { amount: number | null; currency: string | null } {
  if (typeof value === "number" && Number.isFinite(value)) return { amount: value, currency: null };
  const text = asString(value);
  if (!text) return { amount: null, currency: null };
  const currency = detectCurrency(text);
  const cleaned = text.replace(/,/g, "");
  const match = cleaned.match(/(\d+(?:\.\d+)?)\s*(bn|billion|b|mn|million|m|k|thousand)?\b/i);
  if (!match) return { amount: null, currency };
  const baseline = Number(match[1]);
  const suffix = (match[2] || "").toLowerCase();
  const multiplier = ["b", "bn", "billion"].includes(suffix)
    ? 1_000_000_000
    : ["m", "mn", "million"].includes(suffix)
      ? 1_000_000
      : ["k", "thousand"].includes(suffix)
        ? 1_000
        : 1;
  const amount = baseline * multiplier;
  return { amount: Number.isFinite(amount) ? amount : null, currency };
}

function detectCurrency(text: string): string | null {
  const upper = text.toUpperCase();
  if (/KSH|KES/.test(upper)) return "KES";
  if (/GBP|£/.test(upper)) return "GBP";
  if (/EUR|€/.test(upper)) return "EUR";
  if (/AED|د\.إ/.test(upper)) return "AED";
  if (/SGD/.test(upper)) return "SGD";
  if (/USD|\$/.test(upper)) return "USD";
  return null;
}

function defaultCurrency(documentType: string, country: string | null, facts: Record<string, any>): string | null {
  const factsCurrency = asString(facts['currency']);
  if (factsCurrency) return factsCurrency;
  if (documentType === "property") return "KES";
  if (documentType === "ukProperty") return "GBP";
  if (documentType === "uaeProperty") return "AED";
  if (documentType === "sgProperty") return "SGD";
  if (documentType === "usProperty") return "USD";
  const value = (country || "").toLowerCase();
  if (value.includes("kenya") || value === "ke") return "KES";
  if (value.includes("kingdom") || value === "uk") return "GBP";
  if (value.includes("emirates") || value === "uae") return "AED";
  if (value.includes("singapore")) return "SGD";
  if (value.includes("united states") || value === "us") return "USD";
  return null;
}

function normaliseFinancials(
  document: any,
  facts: Record<string, any>,
  priceCurrency: string | null,
): Record<string, unknown> {
  const base = asRecord(document.financials);
  const investment = asRecord(document.investment);
  const metrics = asRecord(document.investmentMetrics);
  const out: Record<string, unknown> = { ...base };
  const currency = asString(base['financialCurrency']) || asString(facts['currency']) || priceCurrency;

  const grossIncome = asNumber(base['grossIncomeAnnual'])
    ?? parseMoney(investment['annualIncome']).amount
    ?? parseMoney(metrics['annualRental']).amount;
  const monthlyIncome = parseMoney(investment['monthlyIncome']).amount ?? parseMoney(metrics['monthlyRental']).amount;
  const operatingExpenses = asNumber(base['operatingExpenses']) ?? parseMoney(metrics['operatingExpenses']).amount;
  const noi = asNumber(base['noi']) ?? asNumber(document.noi) ?? asNumber(facts['noi']);
  const grossYieldPct = asNumber(base['grossYieldPct'])
    ?? parsePercent(document.yield)
    ?? parsePercent(document.annualYield)
    ?? parsePercent(document.grossRentalYield)
    ?? parsePercent(document.capRate)
    ?? parsePercent(document.roi);
  const occupancyPct = asNumber(base['occupancyPct'])
    ?? parsePercent(document.occupancyRate)
    ?? parsePercent(document.occupancy)
    ?? parsePercent(facts['occupancy']);

  if (grossIncome !== null) out['grossIncomeAnnual'] = grossIncome;
  if (monthlyIncome !== null) out['monthlyIncome'] = monthlyIncome;
  if (operatingExpenses !== null) out['operatingExpenses'] = operatingExpenses;
  if (noi !== null) out['noi'] = noi;
  if (grossYieldPct !== null) out['grossYieldPct'] = grossYieldPct;
  if (occupancyPct !== null) out['occupancyPct'] = occupancyPct;

  const yieldText = asString(document.yield) || asString(document.annualYield) || asString(document.roi);
  if (yieldText) out['yieldText'] = yieldText;
  const totalRoi = asString(metrics['totalROI']) || asString(investment['totalROI']);
  if (totalRoi) out['totalROI'] = totalRoi;
  const appreciationRate = asString(metrics['appreciationRate']) || asString(investment['appreciationRate']);
  if (appreciationRate) out['appreciationRate'] = appreciationRate;
  const paybackPeriod = asString(metrics['paybackPeriod']);
  if (paybackPeriod) out['paybackPeriod'] = paybackPeriod;
  if (currency) out['financialCurrency'] = currency;
  return out;
}

function normaliseFacts(document: any, rawFacts: Record<string, any>): Record<string, unknown> {
  const facts: Record<string, unknown> = { ...rawFacts };
  const add = (key: string, value: unknown) => {
    if (value === null || value === undefined) return;
    if (typeof value === "string" && !value.trim()) return;
    if (!(key in facts) || facts[key] === null || facts[key] === undefined) facts[key] = value;
  };

  add("propertyType", asString(document.propertyType) || asString(document.type));
  add("bedrooms", asString(document.bedrooms));
  add("bathrooms", asString(document.bathrooms));
  add("parkingSpaces", asNumber(document.parkingSpaces));
  add("floor", asString(document.floor));
  add("developer", asString(document.developer));
  add("developmentName", asString(document.developmentName));
  add("buildingName", asString(document.buildingName));
  add("industrialType", asString(document.industrialType));
  add("buildingGrade", asString(document.buildingGrade) || asString(document.gradeClassification));
  add("greenMarkLevel", asString(document.greenMarkLevel));
  add("landTenure", asString(document.landTenure));
  add("paymentPlan", asString(document.paymentPlan));
  add("completionDate", asString(document.completionDate));
  add("serviceCharge", textValue(document.serviceCharge));
  add("referenceCode", asString(document.referenceCode));
  add("zipCode", asString(document.zipCode));
  add("postcode", asString(document.postcode));
  add("address", asString(document.address) || asString(document.location));
  add("emirate", asString(document.emirate));
  add("community", asString(document.community));
  add("submarket", asString(document.submarket));
  add("squareFootage", normaliseSizeText(asString(document.squareFootage)) || normaliseSizeText(asString(document.sqft), "sq ft"));
  add("sizeSqft", normaliseSizeText(asString(document.sizeSqft), "sq ft"));
  add("totalArea", textValue(document.totalArea));
  add("grossFloorArea", asNumber(document.grossFloorArea));
  add("siteArea", asNumber(document.siteArea));
  add("netLettableArea", asNumber(document.netLettableArea));
  add("floors", asNumber(document.floors) ?? asNumber(document.floorCount));
  add("yearBuilt", asNumber(document.yearBuilt));
  add("monthlyRent", textValue(document.monthlyRent));
  add("annualRent", textValue(document.annualRent));
  add("majorRefurbishment", textValue(document.majorRefurbishment));
  add("regulatoryNote", asString(document.regulatoryNote));
  add("annualYield", asString(document.annualYield));
  add("yield", asString(document.yield));
  add("occupancyRate", asString(document.occupancyRate));

  for (const detail of asArray(document.details)) {
    const row = asRecord(detail);
    const label = asString(row.label) || asString(row.name) || asString(row.title);
    const value = textValue(row.value);
    if (label && value) add(label, value);
  }
  return facts;
}

function normaliseContact(value: unknown): Record<string, string> | null {
  const contact = asRecord(value);
  const name = asString(contact.name);
  const email = asString(contact.email);
  const phone = asString(contact.phone);
  const title = asString(contact.title);
  if (!name && !email && !phone) return null;
  return {
    ...(name ? { name } : {}),
    ...(email ? { email } : {}),
    ...(phone ? { phone } : {}),
    ...(title ? { title } : {}),
  };
}

function normaliseRichText(value: unknown): unknown {
  if (Array.isArray(value)) return value.length ? value : null;
  if (typeof value === "string") {
    const text = value.trim();
    if (!text) return null;
    const blocks = text
      .split(/\r?\n/)
      .map((line, index) => {
        const trimmed = line.trim();
        if (!trimmed) return null;
        return {
          _type: "block",
          _key: `line-${index}`,
          style: "normal",
          markDefs: [],
          children: [{ _type: "span", _key: `span-${index}`, text: trimmed, marks: [] }],
        };
      })
      .filter((block): block is NonNullable<typeof block> => block !== null);
    return blocks.length ? blocks : null;
  }
  if (value && typeof value === "object") {
    const record = asRecord(value);
    if (Array.isArray(record.children)) return [value];
  }
  return null;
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

function labelFromDocType(value: string | null): string | null {
  if (!value) return null;
  return value.replace(/[_-]+/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function formatNumberText(value: number): string {
  return value.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

function normaliseSizeText(value: string | null, unit?: string): string | null {
  if (!value) return null;
  const text = value.trim();
  if (!text) return null;
  if (/\b(?:sq\.?\s*ft|sqft|sq\.?\s*m|sqm|hectares?|ha|acres?|sq\.?\s*km)\b/i.test(text)) return text;
  return unit ? `${text} ${unit}` : text;
}

function fileNameFromUrl(url: string): string | null {
  try {
    const last = new URL(url).pathname.split("/").pop() || "";
    const decoded = decodeURIComponent(last);
    return decoded || null;
  } catch {
    return null;
  }
}

function extensionFromName(name: string | null): string | null {
  if (!name) return null;
  const match = name.match(/\.([a-z0-9]{1,8})$/i);
  return match?.[1]?.toLowerCase() ?? null;
}

function extensionFromUrl(url: string): string | null {
  return extensionFromName(fileNameFromUrl(url));
}

function normaliseExtension(value: string | null): string | null {
  return value ? value.replace(/^\./, "").toLowerCase() : null;
}

function mimeFromExtension(extension: string | null): string | null {
  if (!extension) return null;
  const map: Record<string, string> = {
    pdf: "application/pdf",
    doc: "application/msword",
    docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    xls: "application/vnd.ms-excel",
    xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ppt: "application/vnd.ms-powerpoint",
    pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    png: "image/png",
    webp: "image/webp",
    dwg: "application/acad",
    zip: "application/zip",
  };
  return map[extension] ?? null;
}

function parsePercent(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  const text = asString(value);
  if (!text) return null;
  const match = text.replace(/,/g, "").match(/-?\d+(?:\.\d+)?/);
  if (!match) return null;
  const number = Number(match[0]);
  return Number.isFinite(number) ? number : null;
}

function uniqueStrings(values: string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}

function stringArray(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  return value.filter((item): item is string => typeof item === "string");
}

function textValue(value: unknown): string | null {
  if (typeof value === "string") return value.trim() || null;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value === "boolean") return value ? "Yes" : "No";
  return null;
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
