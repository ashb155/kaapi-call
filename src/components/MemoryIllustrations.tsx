"use client";

import React from "react";

export function MemoryIllustration({
  variant,
}: {
  variant: "mysuru-wedding" | "recipe-card" | "delhi-winter";
}) {
  if (variant === "recipe-card") {
    return (
      <div className="relative flex h-44 w-full flex-col justify-between overflow-hidden rounded-xl border border-[#DFC9A6] bg-[#FBF2DE] p-4 shadow-inner">
        <div
          className="pointer-events-none absolute inset-0 opacity-40"
          style={{
            backgroundImage:
              "repeating-linear-gradient(transparent, transparent 21px, rgba(194,82,45,0.22) 22px)",
          }}
        />
        <div className="relative flex items-center justify-between text-[11px] font-semibold uppercase tracking-[0.14em] text-[#9F3E1E]">
          <span>Handwritten Note</span>
          <span>1998 · Mysuru</span>
        </div>
        <div className="relative space-y-1.5 font-display text-[#3A281A]">
          <p className="text-base font-semibold leading-snug">
            ಮಸಾಲೆ ದೋಸೆ ಹಿಟ್ಟು
          </p>
          <p className="text-xs leading-relaxed text-[#5C4430]">
            ಅಕ್ಕಿ 3 ಲೋಟ · ಉದ್ದಿನ ಬೇಳೆ 1 · ಮೆಂತ್ಯ 1 ಚಮಚ
          </p>
          <p className="inline-block rounded bg-[#D99429]/25 px-2 py-0.5 text-[11px] font-medium text-[#6B4212]">
            “ಮಳೆ ಇದ್ದಾಗ ಇನ್ನೊಂದು ಗಂಟೆ ಹೆಚ್ಚಿಗೆ ಇಡು!”
          </p>
        </div>
        <div className="relative flex items-center gap-2 text-[10px] font-medium text-[#7B6249]">
          <span className="h-1.5 w-1.5 rounded-full bg-[#C2522D]" />
          <span>Sarvam Vision OCR ready · Margin handwriting</span>
        </div>
      </div>
    );
  }

  if (variant === "mysuru-wedding") {
    return (
      <div className="relative flex h-44 w-full flex-col items-center justify-center overflow-hidden rounded-xl border-2 border-[#D4AF6A] bg-gradient-to-br from-[#8F2F21] via-[#A93D27] to-[#742218] p-4 text-center text-[#FCEFD5]">
        <div className="absolute inset-2 rounded-lg border border-[#F2CF88]/45" />
        <span className="text-[10px] font-semibold uppercase tracking-[0.22em] text-[#F4D594]">
          ॥ शुभ विवाह ॥
        </span>
        <p className="mt-2 font-display text-xl font-semibold tracking-tight text-[#FFF7E6]">
          राजेश &amp; मीनाक्षी
        </p>
        <div className="my-2 h-px w-16 bg-[#F4D594]/60" />
        <p className="text-xs font-medium text-[#F9E7C2]">
          24 नवंबर 1994 · सुबह 10:15 बजे
        </p>
        <p className="mt-1 text-[10px] text-[#F4D594]/85">
          Bengaluru · Palace Grounds
        </p>
      </div>
    );
  }

  return (
    <div className="relative flex h-44 w-full flex-col justify-between overflow-hidden rounded-xl bg-gradient-to-b from-[#E7A96D] via-[#C96C44] to-[#4A353B] p-4 text-[#FFF7EC]">
      {/* Stylized warm sunset & kites */}
      <svg
        viewBox="0 0 320 140"
        className="pointer-events-none absolute inset-0 h-full w-full opacity-90"
        aria-hidden="true"
      >
        <circle cx="240" cy="68" r="28" fill="#FFE19C" opacity="0.72" />
        {/* Kites */}
        <path d="M84 30 L102 44 L84 58 L66 44 Z" fill="#C2522D" opacity="0.9" />
        <path d="M84 58 Q74 74 88 86" stroke="#FFF7EC" strokeWidth="1.2" fill="none" opacity="0.6" />
        <path d="M168 18 L181 28 L168 38 L155 28 Z" fill="#F2CF88" opacity="0.9" />
        <path d="M168 38 Q176 50 162 60" stroke="#FFF7EC" strokeWidth="1.2" fill="none" opacity="0.6" />
        {/* Rooftops silhouette */}
        <path
          d="M0 112 L42 112 L42 92 L95 92 L95 104 L145 104 L145 84 L208 84 L208 106 L262 106 L262 94 L320 94 L320 140 L0 140 Z"
          fill="#2B1D1B"
        />
      </svg>
      <div className="relative flex items-center justify-between text-[10px] font-semibold uppercase tracking-[0.16em] text-[#FFF3DF]/90">
        <span>Vintage Print</span>
        <span>2009 · Jaipur</span>
      </div>
      <div className="relative">
        <p className="font-display text-sm font-medium text-[#FFF8EE]">
          Makarsankranti Terrace Evening
        </p>
        <p className="text-[11px] text-[#FFE8CC]/80">
          Plain photo · No printed text on back
        </p>
      </div>
    </div>
  );
}
