"use client";

import React, { useEffect, useRef, useState } from "react";
import { Trash2 } from "lucide-react";
import { askTwice } from "@/lib/ask-twice";
import { onlyHere } from "@/lib/phone-store";
import { BUTTON, QUIET } from "./RadarCard";

/** Two unhurried taps remove a recording. Then the keyboard goes to `next`, usually Record. */
export function RemoveButton({
  onRemove,
  next,
  disabled,
}: {
  onRemove: () => void;
  next: () => HTMLElement | null | undefined;
  disabled?: boolean;
}) {
  const [, redraw] = useState(0);
  const latest = useRef({ onRemove, next });
  latest.current = { onRemove, next };
  const [removal] = useState(() =>
    askTwice(
      () => {
        latest.current.onRemove();
        setTimeout(() => latest.current.next()?.focus()); // once Record is back on screen
      },
      () => redraw((n) => n + 1)
    )
  );
  useEffect(() => () => removal.forget(), [removal]);
  return (
    <>
      <button
        type="button"
        onClick={removal.tap}
        onKeyDown={(e) => e.repeat && e.preventDefault()} // a held key taps again and again
        disabled={disabled}
        className={removal.asking ? `${BUTTON} bg-[#9F3E1E] text-white` : QUIET}
      >
        <Trash2 className="h-4 w-4" />
        {removal.asking ? "Remove?" : "Remove"}
      </button>
      <span role="status" className="sr-only">
        {removal.asking && "Tap again to remove"}
      </span>
    </>
  );
}

/** Said beside a recording that this phone couldn't store. */
export function OnlyHere({ id }: { id: string }) {
  return onlyHere(id) ? (
    <p className="basis-full text-sm font-semibold text-[#8A3416]">
      This phone can&apos;t store it, so it&apos;s only kept until you close this page.
    </p>
  ) : null;
}
