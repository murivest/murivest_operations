// src/components/app/CourseThumbnail.tsx
// Murivest · Course cover thumbnail / hero image.
//
// Every Murivest Academy course card shows a small cover image, and every
// course page opens with a small hero banner using the same image:
//   * administrator-created courses use their `image_url` (set when the
//     course is added, editable on the course page) when present;
//   * otherwise a branded Murivest skyline tile with the course initials is
//     rendered, so every card always has imagery.

import { useId } from "react";

import { cn } from "@/lib/utils";

function initialsFor(title: string): string {
  const words = title.replace(/[^a-zA-Z0-9 ]/g, " ").trim().split(/\s+/).filter(Boolean);
  const first = words[0] ?? "";
  const second = words[1] ?? "";
  if (!first) return "M";
  if (!second) return first.slice(0, 2).toUpperCase();
  return (first.charAt(0) + second.charAt(0)).toUpperCase();
}

export function CourseThumbnail({
  imageUrl,
  title,
  category,
  className,
}: {
  imageUrl?: string | null | undefined;
  title: string;
  category?: string | null | undefined;
  className?: string | undefined;
}) {
  const gradientId = useId().replace(/[^a-zA-Z0-9_-]/g, "");

  if (imageUrl) {
    return (
      <div className={cn("relative overflow-hidden bg-[#1C2B1E]", className)}>
        <img
          src={imageUrl}
          alt={title}
          loading="lazy"
          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.04]"
        />
      </div>
    );
  }

  return (
    <div className={cn("relative flex items-center justify-center overflow-hidden bg-[#1C2B1E]", className)}>
      <svg
        className="absolute inset-0 h-full w-full"
        viewBox="0 0 640 360"
        preserveAspectRatio="xMidYMid slice"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#24361F" />
            <stop offset="55%" stopColor="#1C2B1E" />
            <stop offset="100%" stopColor="#2E4033" />
          </linearGradient>
        </defs>
        <rect width="640" height="360" fill={`url(#${gradientId})`} />
        <circle cx="512" cy="86" r="44" fill="#C9A87C" opacity="0.85" />
        <circle cx="512" cy="86" r="64" fill="none" stroke="#C9A87C" strokeOpacity="0.35" strokeWidth="2" />
        <g fill="#FAF8F3" opacity="0.16">
          <rect x="36" y="150" width="70" height="210" />
          <rect x="118" y="104" width="58" height="256" />
          <rect x="188" y="178" width="84" height="182" />
          <rect x="416" y="130" width="64" height="230" />
          <rect x="492" y="172" width="92" height="188" />
        </g>
        <rect x="0" y="354" width="640" height="6" fill="#8B6C2A" />
      </svg>
      <div className="relative flex flex-col items-center px-4 text-center">
        <span className="text-3xl font-bold tracking-wide text-[#C9A87C] sm:text-4xl">
          {initialsFor(title)}
        </span>
        {category ? (
          <span className="mt-1 text-[10px] font-semibold uppercase tracking-[0.2em] text-[#F5F2ED]/80">
            {category}
          </span>
        ) : null}
      </div>
    </div>
  );
}
