import React from "react";
import type { FamilyMember } from "@/lib/types";

const SAMPLE_AVATARS: Record<string, string> = {
  ajji: "/art/avatar-ajji.jpg",
  amma: "/art/avatar-amma.jpg",
  papa: "/art/avatar-papa.jpg",
  diya: "/art/avatar-diya.jpg",
};

interface MemberAvatarProps {
  member?: Pick<FamilyMember, "id" | "avatarInitials" | "accentColor">;
  className?: string;
  textClassName?: string;
}

/** Displays the hand-painted portrait for sample family members, falling back to initials. */
export function MemberAvatar({
  member,
  className = "h-8 w-8 rounded-xl",
  textClassName = "text-[10px]",
}: MemberAvatarProps) {
  // Each visitor's copy of the sample has its own ids, which end in these names
  const src = member ? SAMPLE_AVATARS[member.id.split("-").at(-1)!] : undefined;

  return (
    <span
      aria-hidden
      className={`inline-flex shrink-0 items-center justify-center overflow-hidden border border-[#E8DCCA]/80 font-bold text-white ${className} ${textClassName}`}
      style={{ backgroundColor: member?.accentColor || "#6E5B4B" }}
    >
      {src ? (
        <img src={src} alt="" className="h-full w-full object-cover object-top" />
      ) : (
        member?.avatarInitials || "FM"
      )}
    </span>
  );
}
