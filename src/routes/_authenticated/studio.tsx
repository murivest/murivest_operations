import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect } from "react";

import { STUDIO_URL } from "@/lib/constants";
import { LoadingState, PageHeader, Panel } from "@/components/app/ui-kit";
import { Button } from "@/components/ui/button";
import { propertySearch } from "@/lib/property-search";

export const Route = createFileRoute("/_authenticated/studio")({
  component: SanityStudioRedirectPage,
});

function studioTarget(): string {
  const configured =
    (import.meta.env["VITE_SANITY_STUDIO_URL"] as string | undefined)?.trim() ||
    (import.meta.env["VITE_STUDIO_URL"] as string | undefined)?.trim();
  return configured || STUDIO_URL;
}

function SanityStudioRedirectPage() {
  const target = studioTarget();

  useEffect(() => {
    // The Sanity Studio is hosted on the main website and cannot be framed
    // (X-Frame-Options: DENY), so hand off the browser directly to it.
    window.location.replace(target);
  }, [target]);

  return (
    <div className="mx-auto max-w-2xl space-y-5 px-4 py-10">
      <PageHeader
        title="Sanity Studio"
        description="Opening Murivest's Sanity Studio to manage properties, brochures and property documents."
        actions={
          <Button asChild variant="outline" size="sm">
            <Link to="/app/properties" search={propertySearch("portfolio")}>Back to property portfolio</Link>
          </Button>
        }
      />
      <Panel title="Redirecting to Sanity Studio" description={target}>
        <LoadingState label="Opening Sanity Studio…" />
        <p className="text-center text-sm text-muted-foreground">
          If you are not redirected automatically,{" "}
          <a href={target} target="_blank" rel="noopener noreferrer" className="font-medium text-primary hover:underline">
            open Sanity Studio
          </a>
          . Property documents attached to each listing are also available in the Properties tab.
        </p>
      </Panel>
    </div>
  );
}
