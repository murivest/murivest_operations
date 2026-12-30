import { Film } from "lucide-react";

import { isDirectVideoUrl, youtubeEmbedUrl } from "@/lib/video";
import { cn } from "@/lib/utils";

export function VideoEmbed({
  url,
  title,
  description,
  className,
  compact = false,
}: {
  url: string | null | undefined;
  title: string;
  description?: string | null | undefined;
  className?: string | undefined;
  compact?: boolean | undefined;
}) {
  const embed = youtubeEmbedUrl(url);

  if (embed) {
    return (
      <figure className={cn("overflow-hidden rounded-lg border border-border bg-black/95", className)}>
        <div className="aspect-video w-full">
          <iframe
            src={embed}
            title={title}
            loading="lazy"
            allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
            referrerPolicy="strict-origin-when-cross-origin"
            allowFullScreen
            className="h-full w-full"
          />
        </div>
        {description ? (
          <figcaption className="border-t border-border bg-background px-3 py-2 text-xs italic text-muted-foreground">
            {description}
          </figcaption>
        ) : null}
      </figure>
    );
  }

  if (isDirectVideoUrl(url)) {
    return (
      <figure className={cn("overflow-hidden rounded-lg border border-border bg-black/95", className)}>
        <video controls playsInline preload="metadata" src={url ?? undefined} className="aspect-video w-full" />
        {description ? (
          <figcaption className="border-t border-border bg-background px-3 py-2 text-xs italic text-muted-foreground">
            {description}
          </figcaption>
        ) : null}
      </figure>
    );
  }

  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border bg-muted/30 text-center",
        compact ? "px-4 py-6" : "aspect-video px-6 py-8",
        className,
      )}
    >
      <span className="inline-flex size-10 items-center justify-center rounded-full bg-primary/10 text-primary">
        <Film className="size-5" />
      </span>
      <p className="text-sm font-medium text-foreground">Video illustration pending</p>
      <p className="max-w-md text-xs text-muted-foreground">
        {description || "An administrator will add the unlisted YouTube walkthrough link for this module."}
      </p>
    </div>
  );
}
