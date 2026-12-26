import React, { useState } from "react";
import { Copy } from "lucide-react";

/** A private link with a copy button. The server keeps only a hash, so this is the one time it can be shown. */
export function LinkBox({ url, label }: { url: string; label: string }) {
  const [copied, setCopied] = useState<"yes" | "failed" | null>(null);
  return (
    <>
      <div className="mt-2 flex gap-2">
        <input
          readOnly
          value={url}
          aria-label={label}
          onFocus={(e) => e.target.select()}
          className="min-w-0 flex-1 rounded-xl border border-[#E8DCCA] bg-[#FFFBF4] px-2 text-xs"
        />
        <button
          type="button"
          onClick={() =>
            navigator.clipboard
              ? navigator.clipboard.writeText(url).then(
                  () => setCopied("yes"),
                  () => setCopied("failed")
                )
              : setCopied("failed")
          }
          className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl bg-[#2F6B55] px-3 text-sm font-semibold text-white"
        >
          <Copy className="h-3.5 w-3.5" />
          {copied === "yes" ? "Copied" : "Copy"}
        </button>
      </div>
      {copied === "failed" && <p className="mt-1.5 text-sm">Press and hold the link to copy it.</p>}
    </>
  );
}
