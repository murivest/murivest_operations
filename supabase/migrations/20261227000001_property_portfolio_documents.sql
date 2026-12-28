-- ---------------------------------------------------------------------------
-- Property portfolio documents
--   1. Attach source documents (brochures, business cases, floor plans, linked
--      document assets) to each imported Sanity property.
--   2. Keep standalone document-library assets from Sanity available to the
--      Properties tab without exposing any source-project credentials.
-- Read-only for staff; only the server-side import (service_role) writes.
-- ---------------------------------------------------------------------------

ALTER TABLE public.imported_properties
  ADD COLUMN IF NOT EXISTS documents jsonb NOT NULL DEFAULT '[]'::jsonb;

CREATE TABLE IF NOT EXISTS public.imported_property_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id uuid NOT NULL REFERENCES public.sanity_property_sources(id) ON DELETE CASCADE,
  project_id text NOT NULL,
  dataset text NOT NULL,
  document_id text NOT NULL,
  document_type text NOT NULL,
  title text NOT NULL,
  doc_type text,
  description text,
  access_tier text,
  file_url text,
  file_name text,
  file_extension text,
  file_size bigint,
  mime_type text,
  downloadable boolean,
  published boolean,
  publish_date timestamptz,
  linked_property_document_id text,
  synced_at timestamptz NOT NULL DEFAULT now(),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, dataset, document_type, document_id)
);

GRANT SELECT ON public.imported_property_documents TO authenticated;
GRANT ALL ON public.imported_property_documents TO service_role;
ALTER TABLE public.imported_property_documents ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "imported_property_documents read" ON public.imported_property_documents;
CREATE POLICY "imported_property_documents read" ON public.imported_property_documents
  FOR SELECT TO authenticated
  USING (is_active = true AND public.can('properties.view'));

DROP TRIGGER IF EXISTS t_imported_property_documents_updated ON public.imported_property_documents;
CREATE TRIGGER t_imported_property_documents_updated
  BEFORE UPDATE ON public.imported_property_documents
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE INDEX IF NOT EXISTS idx_imported_property_documents_source
  ON public.imported_property_documents(source_id, is_active);
CREATE INDEX IF NOT EXISTS idx_imported_property_documents_published
  ON public.imported_property_documents(publish_date DESC NULLS LAST, title);
CREATE INDEX IF NOT EXISTS idx_imported_property_documents_linked
  ON public.imported_property_documents(linked_property_document_id)
  WHERE linked_property_document_id IS NOT NULL;
