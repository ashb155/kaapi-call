"use client";

import React from "react";

const MEMORY_PHOTO_MAP: Record<
  "mysuru-wedding" | "recipe-card" | "delhi-winter",
  { src: string; alt: string; stamp: string }
> = {
  "recipe-card": {
    src: "/memories/recipe-card-1998.jpg",
    alt: "Aged handwritten recipe notebook beside a steel filter kaapi tumbler and spices in morning light",
    stamp: "1998 · Mysuru",
  },
  "mysuru-wedding": {
    src: "/memories/wedding-1994.jpg",
    alt: "Maroon and gold wedding keepsake envelope resting on a cream Kanjeevaram silk saree with jasmine buds",
    stamp: "1994 · Bengaluru",
  },
  "delhi-winter": {
    src: "/memories/terrace-kites-2009.jpg",
    alt: "Cousins laughing and flying kites on a sunlit Jaipur rooftop terrace during Makarsankranti",
    stamp: "2009 · Jaipur",
  },
};

export function MemoryIllustration({
  variant,
}: {
  variant: "mysuru-wedding" | "recipe-card" | "delhi-winter";
}) {
  const photo = MEMORY_PHOTO_MAP[variant];

  return (
    <div className="group relative overflow-hidden rounded-2xl border border-[#DFC9A6] bg-[#FFFDF8] p-1.5 shadow-sm">
      <div className="relative h-48 w-full overflow-hidden rounded-xl bg-[#231A14]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={photo.src}
          alt={photo.alt}
          className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
        />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#231A14]/45 via-transparent to-transparent" />
        <span className="absolute bottom-2.5 left-2.5 rounded-full bg-[#231A14]/70 px-2.5 py-0.5 text-[10px] font-semibold tracking-wide text-[#FFF7EA] backdrop-blur-xs">
          {photo.stamp}
        </span>
      </div>
    </div>
  );
}
