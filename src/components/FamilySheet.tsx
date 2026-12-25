"use client";

import React, { useEffect, useState } from "react";
import { Check, Copy, Link2, Loader2, Pencil, Plus, Trash2, Users, X } from "lucide-react";
import { LANGUAGE_LIST, LANGUAGES } from "@/lib/languages";
import type { Session } from "@/lib/session";
import type { FamilyMember, FamilyProfile, SupportedLang } from "@/lib/types";

type Role = NonNullable<FamilyMember["role"]>;

const ROLE_LABELS: Record<Role, string> = {
  "": "Link not set up",
  caller: "Hears notes and sees who to call",
  elder: "Only sends voice notes",
};

interface FamilySheetProps {
  session: Session;
  open: boolean;
  onClose: () => void;
  family: FamilyProfile | null;
  members: FamilyMember[];
  onFamilyRenamed: (family: FamilyProfile) => void;
  onMembersChanged: (members: FamilyMember[], msg: string) => void;
}

export function FamilySheet({
  session,
  open,
  onClose,
  family,
  members,
  onFamilyRenamed,
  onMembersChanged,
}: FamilySheetProps) {
  const [familyName, setFamilyName] = useState(family?.name || "");
  const [savingFamily, setSavingFamily] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [relation, setRelation] = useState("");
  const [city, setCity] = useState("");
  const [phone, setPhone] = useState("");
  const [preferredLang, setPreferredLang] = useState<SupportedLang>("en-IN");
  const [targetEveryDays, setTargetEveryDays] = useState<number>(4);
  const [voiceGender, setVoiceGender] = useState<"female" | "male">("female");
  const [bio, setBio] = useState("");
  const [role, setRole] = useState<Role>("");
  const [saving, setSaving] = useState(false);

  const [confirmResetId, setConfirmResetId] = useState<string | null>(null);
  const [linkBusy, setLinkBusy] = useState(false);
  // The server keeps only a hash of a link, so this is the one time it can be shown
  const [madeLink, setMadeLink] = useState<{ memberId: string; url: string } | null>(null);
  const [copied, setCopied] = useState<"yes" | "failed" | null>(null);
  const hasLinks = session.kind === "real";
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (family?.name) setFamilyName(family.name);
  }, [family?.name]);

  if (!open) return null;

  function resetForm() {
    setEditingId(null);
    setShowAdd(false);
    setName("");
    setRelation("");
    setCity("");
    setPhone("");
    setPreferredLang("en-IN");
    setTargetEveryDays(4);
    setVoiceGender("female");
    setBio("");
    setRole("");
    setError(null);
  }

  function startEdit(m: FamilyMember) {
    setShowAdd(false);
    setEditingId(m.id);
    setName(m.name);
    setRelation(m.relation);
    setCity(m.city);
    setPhone(m.phone);
    setPreferredLang(m.preferredLang);
    setTargetEveryDays(m.targetEveryDays || 4);
    setVoiceGender(m.voiceGender || "female");
    setBio(m.bio);
    setRole(m.role || "");
    setError(null);
  }

  async function handleSaveFamilyName() {
    if (!familyName.trim()) return;
    setSavingFamily(true);
    try {
      const res = await fetch("/api/family", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: familyName.trim() }),
      });
      const d = await res.json();
      if (res.ok && d.family) onFamilyRenamed(d.family);
    } finally {
      setSavingFamily(false);
    }
  }

  async function handleSaveMember() {
    if (!name.trim()) {
      setError("Please enter a name.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const payload = {
        name: name.trim(),
        relation: relation.trim(),
        city: city.trim(),
        phone: phone.trim(),
        preferredLang,
        targetEveryDays,
        voiceGender,
        bio: bio.trim(),
        role: hasLinks && role && editingId !== session.memberId ? role : undefined,
      };

      const res = editingId
        ? await fetch(`/api/members/${editingId}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          })
        : await fetch("/api/members", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || "Could not save member");

      onMembersChanged(
        d.members,
        editingId ? `Updated ${payload.name}` : `Added ${payload.name} to your circle!`
      );
      resetForm();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  async function handleLink(m: FamilyMember) {
    if (!m.role) {
      startEdit(m);
      setError(`Choose what ${m.name} can do and save, then make the link.`);
      return;
    }
    if (m.hasLink && confirmResetId !== m.id) {
      setConfirmResetId(m.id);
      return;
    }
    setConfirmResetId(null);
    setError(null);
    setLinkBusy(true);
    try {
      const res = await fetch("/api/links", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ memberId: m.id, reset: Boolean(m.hasLink) }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || "Could not make the link");
      setMadeLink({ memberId: m.id, url: window.location.origin + d.link });
      setCopied(null);
      onMembersChanged(d.members, `New link for ${m.name}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not make the link");
    } finally {
      setLinkBusy(false);
    }
  }

  async function handleDeleteMember(id: string, memberName: string) {
    setError(null);
    try {
      const res = await fetch(`/api/members/${id}`, { method: "DELETE" });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || "Could not remove member");
      setConfirmDeleteId(null);
      onMembersChanged(d.members, `Removed ${memberName}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Delete failed");
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-[#231A14]/45 backdrop-blur-[2px] md:items-center md:p-4">
      <div className="no-scrollbar max-h-[88dvh] w-full max-w-[430px] overflow-y-auto rounded-t-3xl border border-[#E8DCCA] bg-[#FAF5EC] p-5 shadow-2xl md:rounded-3xl">
        <div className="mb-4 flex items-start justify-between">
          <div>
            <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.16em] text-[#2F6B55]">
              <Users className="h-3.5 w-3.5" />
              Family Circle
            </p>
            <h2 className="font-display text-2xl font-semibold text-[#231A14]">
              Manage People
            </h2>
          </div>
          <button
            type="button"
            onClick={() => {
              resetForm();
              setMadeLink(null);
              setConfirmResetId(null);
              onClose();
            }}
            aria-label="Close family circle"
            className="rounded-full p-2 text-[#6E5B4B] hover:bg-[#E8DCCA]/60"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Rename Family Circle */}
        <div className="mb-4 rounded-2xl border border-[#E8DCCA] bg-[#FFFBF4] p-3">
          <label className="mb-1 block text-[10px] font-bold uppercase tracking-[0.14em] text-[#6E5B4B]">
            Family name
          </label>
          <div className="flex gap-2">
            <input
              value={familyName}
              onChange={(e) => setFamilyName(e.target.value)}
              className="flex-1 rounded-xl border border-[#E8DCCA] bg-[#FAF5EC] px-3 py-1.5 text-sm font-medium focus:border-[#2F6B55] focus:outline-none"
            />
            <button
              type="button"
              onClick={handleSaveFamilyName}
              disabled={savingFamily}
              className="rounded-xl bg-[#231A14] px-3 py-1.5 text-xs font-semibold text-[#FAF5EC]"
            >
              {savingFamily ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Save"}
            </button>
          </div>
        </div>

        {error && (
          <p className="mb-3 rounded-xl bg-[#C2522D]/10 px-3 py-2 text-xs text-[#9F3E1E]">
            {error}
          </p>
        )}

        {/* Member List */}
        <div className="space-y-2">
          {members.map((m) => (
            <div key={m.id} className="rounded-2xl border border-[#E8DCCA] bg-[#FFFBF4] p-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-3">
                  <span
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-xs font-bold text-white"
                    style={{ backgroundColor: m.accentColor }}
                  >
                    {m.avatarInitials}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-[#231A14]">
                      {m.name}
                      {m.id === session.memberId && " (you)"}
                    </p>
                    <p className="truncate text-[11px] text-[#6E5B4B]">
                      {[
                        m.relation,
                        m.city,
                        LANGUAGES[m.preferredLang].nativeLabel,
                        `${m.voiceGender === "male" ? "Male" : "Female"} voice`,
                        `${m.targetEveryDays || 4}d`,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => startEdit(m)}
                    aria-label={`Edit ${m.name}`}
                    className="rounded-lg p-1.5 text-[#6E5B4B] hover:bg-[#E8DCCA]/70"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  {m.id === session.memberId ? null : confirmDeleteId === m.id ? (
                    <button
                      type="button"
                      onClick={() => handleDeleteMember(m.id, m.name)}
                      className="rounded-lg bg-[#C2522D] px-2 py-1 text-[10px] font-bold text-white"
                    >
                      Remove?
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(m.id)}
                      aria-label={`Delete ${m.name}`}
                      className="rounded-lg p-1.5 text-[#8E7A68] hover:bg-[#C2522D]/10 hover:text-[#C2522D]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {hasLinks && (
                <div className="mt-2 flex items-center justify-between gap-2 border-t border-[#E8DCCA] pt-2">
                  <span className="text-xs text-[#6E5B4B]">{ROLE_LABELS[m.role || ""]}</span>
                  <button
                    type="button"
                    onClick={() => handleLink(m)}
                    disabled={linkBusy}
                    className={`inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold disabled:opacity-60 ${
                      confirmResetId === m.id ? "bg-[#C2522D] text-white" : "bg-[#2F6B55]/12 text-[#2F6B55]"
                    }`}
                  >
                    <Link2 className="h-3.5 w-3.5" />
                    {confirmResetId === m.id
                      ? "Yes, reset"
                      : m.id === session.memberId
                        ? "Get a link for me"
                        : m.hasLink
                          ? "Reset link"
                          : "Make link"}
                  </button>
                </div>
              )}
              {confirmResetId === m.id && (
                <p className="mt-2 text-xs text-[#9F3E1E]">
                  {m.id === session.memberId
                    ? "Every other phone using your link will be signed out. This one stays."
                    : `${m.name}'s old link will stop working at once.`}
                </p>
              )}
              {madeLink?.memberId === m.id && (
                <div className="mt-2 rounded-xl bg-[#2F6B55]/10 p-2.5 text-xs text-[#231A14]">
                  <p>
                    {m.id === session.memberId
                      ? "Keep this link safe. It opens the app as you on another phone."
                      : `Send this to ${m.name} only. It opens the app as them.`}{" "}
                    It is shown once.
                  </p>
                  <div className="mt-2 flex gap-2">
                    <input
                      readOnly
                      value={madeLink.url}
                      aria-label={`Private link for ${m.name}`}
                      onFocus={(e) => e.target.select()}
                      className="min-w-0 flex-1 rounded-lg border border-[#E8DCCA] bg-white px-2 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        navigator.clipboard
                          ? navigator.clipboard.writeText(madeLink.url).then(
                              () => setCopied("yes"),
                              () => setCopied("failed")
                            )
                          : setCopied("failed")
                      }
                      className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg bg-[#2F6B55] px-3 font-semibold text-white"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      {copied === "yes" ? "Copied" : "Copy"}
                    </button>
                  </div>
                  {copied === "failed" && <p className="mt-1.5">Press and hold the link to copy it.</p>}
                </div>
              )}
            </div>
          ))}
        </div>

        {/* Add / Edit Form */}
        {showAdd || editingId ? (
          <div className="mt-4 space-y-2.5 rounded-2xl border border-[#2F6B55]/35 bg-[#FFFBF4] p-3.5">
            <p className="text-xs font-bold text-[#2F6B55]">
              {editingId ? "Edit family member" : "Add family member"}
            </p>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Name (e.g., Thatha / Nani / Rohan)"
              className="w-full rounded-xl border border-[#E8DCCA] bg-[#FAF5EC] px-3 py-2 text-sm focus:border-[#2F6B55] focus:outline-none"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                value={relation}
                onChange={(e) => setRelation(e.target.value)}
                placeholder="Relation (e.g. Uncle)"
                className="rounded-xl border border-[#E8DCCA] bg-[#FAF5EC] px-3 py-2 text-sm focus:border-[#2F6B55] focus:outline-none"
              />
              <input
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="City (e.g. Hubballi)"
                className="rounded-xl border border-[#E8DCCA] bg-[#FAF5EC] px-3 py-2 text-sm focus:border-[#2F6B55] focus:outline-none"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <select
                value={preferredLang}
                onChange={(e) => setPreferredLang(e.target.value as SupportedLang)}
                className="rounded-xl border border-[#E8DCCA] bg-[#FAF5EC] px-3 py-2 text-sm focus:border-[#2F6B55] focus:outline-none"
              >
                {LANGUAGE_LIST.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.nativeLabel}
                  </option>
                ))}
              </select>
              <select
                value={targetEveryDays}
                onChange={(e) => setTargetEveryDays(Number(e.target.value))}
                aria-label="Target call frequency"
                className="rounded-xl border border-[#E8DCCA] bg-[#FAF5EC] px-3 py-2 text-sm focus:border-[#2F6B55] focus:outline-none"
              >
                <option value={2}>Call every 2 days</option>
                <option value={3}>Call every 3 days</option>
                <option value={4}>Call every 4 days</option>
                <option value={7}>Call weekly (7d)</option>
                <option value={14}>Call every 2 weeks</option>
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="Phone with country code"
                className="rounded-xl border border-[#E8DCCA] bg-[#FAF5EC] px-3 py-2 text-sm focus:border-[#2F6B55] focus:outline-none"
              />
              <select
                value={voiceGender}
                onChange={(e) => setVoiceGender(e.target.value as "female" | "male")}
                aria-label="Voice gender"
                className="rounded-xl border border-[#E8DCCA] bg-[#FAF5EC] px-3 py-2 text-sm focus:border-[#2F6B55] focus:outline-none"
              >
                <option value="female">Female voice</option>
                <option value="male">Male voice</option>
              </select>
            </div>
            <input
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="Short note (loves cricket, morning walks...)"
              className="w-full rounded-xl border border-[#E8DCCA] bg-[#FAF5EC] px-3 py-2 text-sm focus:border-[#2F6B55] focus:outline-none"
            />
            {hasLinks && editingId !== session.memberId && (
              <select
                value={role}
                onChange={(e) => setRole(e.target.value as Role)}
                aria-label="What their private link lets them do"
                className="w-full rounded-xl border border-[#E8DCCA] bg-[#FAF5EC] px-3 py-2 text-sm focus:border-[#2F6B55] focus:outline-none"
              >
                <option value="" disabled>
                  What can they do?
                </option>
                <option value="caller">{ROLE_LABELS.caller}</option>
                <option value="elder">{ROLE_LABELS.elder}</option>
              </select>
            )}
            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={handleSaveMember}
                disabled={saving}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#2F6B55] py-2.5 text-xs font-semibold text-white"
              >
                {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                {editingId ? "Save Changes" : "Add to Circle"}
              </button>
              <button
                type="button"
                onClick={resetForm}
                className="rounded-xl border border-[#E8DCCA] px-3 py-2.5 text-xs font-semibold text-[#6E5B4B]"
              >
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => {
              resetForm();
              setShowAdd(true);
            }}
            className="mt-4 flex w-full items-center justify-center gap-1.5 rounded-2xl border border-dashed border-[#2F6B55]/50 bg-[#FFFBF4] py-3 text-xs font-semibold text-[#2F6B55] hover:bg-[#2F6B55]/5"
          >
            <Plus className="h-4 w-4" />
            Add Family Member
          </button>
        )}
      </div>
    </div>
  );
}
