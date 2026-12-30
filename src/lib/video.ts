/**
 * YouTube helpers for training videos.
 *
 * `rel=0`, `modestbranding=1` and `iv_load_policy=3` on the privacy-enhanced
 * youtube-nocookie.com player minimise related/suggested videos and
 * annotations. YouTube still controls its end screen, but these are the
 * strongest embed parameters available without a custom player.
 */
export function youtubeVideoId(value: string | null | undefined): string | null {
  const raw = value?.trim();
  if (!raw) return null;
  if (/REPLACE_WITH|VIDEO_ID|PENDING/i.test(raw)) return null;

  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return null;
  }

  const host = parsed.hostname.replace(/^www\./i, "").toLowerCase();
  let candidate: string | null = null;

  if (host === "youtu.be") {
    candidate = parsed.pathname.split("/").filter(Boolean)[0] ?? null;
  } else if (
    host === "youtube.com" ||
    host === "m.youtube.com" ||
    host === "music.youtube.com" ||
    host === "youtube-nocookie.com"
  ) {
    if (parsed.pathname === "/watch") {
      candidate = parsed.searchParams.get("v");
    } else {
      const match = parsed.pathname.match(/^\/(?:embed|shorts|live)\/([A-Za-z0-9_-]+)/);
      candidate = match?.[1] ?? null;
    }
  }

  return candidate && /^[A-Za-z0-9_-]{6,}$/.test(candidate) ? candidate : null;
}

export function youtubeEmbedUrl(value: string | null | undefined): string | null {
  const id = youtubeVideoId(value);
  if (!id) return null;

  const params = new URLSearchParams({
    rel: "0",
    modestbranding: "1",
    iv_load_policy: "3",
    playsinline: "1",
    controls: "1",
    fs: "1",
    cc_load_policy: "0",
    autoplay: "0",
  });

  return `https://www.youtube-nocookie.com/embed/${id}?${params.toString()}`;
}

export function isDirectVideoUrl(value: string | null | undefined): boolean {
  const raw = value?.trim();
  if (!raw) return false;
  return /\.(?:mp4|webm|mov|m4v)(?:\?|#|$)/i.test(raw);
}
