"use client";

import React from "react";

const MEMORY_PHOTO_MAP: Record<
  "mysuru-wedding" | "recipe-card" | "delhi-winter",
  { src: string; alt: string }
> = {
  "recipe-card": {
    src: "/memories/recipe-card-1998.jpg",
    alt: "Aged handwritten recipe notebook beside a steel filter kaapi tumbler and spices in morning light",
  },
  "mysuru-wedding": {
    src: "/memories/wedding-1994.jpg",
    alt: "Maroon and gold wedding keepsake envelope resting on a cream Kanjeevaram silk saree with jasmine buds",
  },
  "delhi-winter": {
    src: "/memories/terrace-kites-2009.jpg",
    alt: "Cousins laughing and flying kites on a sunlit Jaipur rooftop terrace during Makarsankranti",
  },
};

export function MemoryIllustration({
  variant,
}: {
  variant: "mysuru-wedding" | "recipe-card" | "delhi-winter";
}) {
  const photo = MEMORY_PHOTO_MAP[variant];

  return (
    <div className="relative overflow-hidden rounded-2xl border border-[#DFC9A6] bg-[#FFFDF8] p-1.5">
      <div className="relative h-48 w-full overflow-hidden rounded-xl bg-[#231A14]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={photo.src}
          alt={`Sample photo, made by AI: ${photo.alt}`}
          className="h-full w-full object-cover"
        />
        <span className="absolute bottom-2.5 left-2.5 rounded-full bg-[#231A14]/85 px-2.5 py-0.5 text-xs font-semibold text-[#FFF7EA]">
          Sample photo, made by AI
        </span>
      </div>
    </div>
  );
}
