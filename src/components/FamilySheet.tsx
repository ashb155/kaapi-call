"use client";

import React, { useEffect, useState } from "react";
import { Check, Link2, Loader2, Pencil, Plus, Trash2, Users, X } from "lucide-react";
import { COUNTRIES } from "@/lib/countries";
import { fetchAs, whyFailed } from "@/lib/drafts";
import { LANGUAGE_LIST, LANGUAGES } from "@/lib/languages";
import { phoneField, zoneFits, zonesIn } from "@/lib/member-form";
import type { Session } from "@/lib/session";
import type { FamilyMember, FamilyProfile, SupportedLang } from "@/lib/types";
import { LinkBox } from "./LinkBox";
import { Problem, useProblem } from "./Message";

type Role = NonNullable<FamilyMember["role"]>;

const ROLE_LABELS: Record<Role, string> = {
  "": "Link not set up",
  caller: "Hears notes and sees who to call",
  elder: "Only sends voice notes",
};

const LABEL = "block text-sm font-semibold text-[#231A14]";
const FIELD =
  "mt-1 block min-h-12 w-full rounded-xl border border-[#E8DCCA] bg-[#FAF5EC] px-3 text-base font-normal focus:border-[#2F6B55] focus:outline-none";
const zoneLabel = (zone: string) => zone.replaceAll("_", " ");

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
  const [country, setCountry] = useState("");
  const [timezone, setTimezone] = useState("");
  const [zoneCleared, setZoneCleared] = useState(false); // because the country changed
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
  const isReal = session.kind === "real";
  const [error, setError, tries] = useProblem();

  useEffect(() => {
    if (family?.name) setFamilyName(family.name);
  }, [family?.name]);

  if (!open) return null;

  const formOpen = showAdd || editingId !== null;
  const phoneNow = phoneField(phone, country, members.find((m) => m.id === editingId));
  const nearZones = formOpen ? zonesIn(country) : [];
  const allZones = formOpen ? (Intl.supportedValuesOf?.("timeZone") ?? []) : [];

  function chooseZone(zone: string) {
    setTimezone(zone);
    setZoneCleared(false);
  }

  function chooseCountry(code: string) {
    setCountry(code);
    setError(null);
    if (!zoneFits(timezone, code)) {
      setTimezone("");
      setZoneCleared(true);
    }
  }

  function resetForm() {
    setEditingId(null);
    setShowAdd(false);
    setName("");
    setRelation("");
    setCity("");
    setPhone("");
    setCountry("");
    chooseZone("");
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
    setCountry(m.country || "");
    chooseZone(m.timezone || "");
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
    setError(null);
    try {
      const res = await fetchAs(session.memberId, "/api/family", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: familyName.trim() }),
      });
      const d = await res.json();
      if (!res.ok || !d.family) throw new Error(d.error || "The name wasn't saved. Please try again.");
      onFamilyRenamed(d.family);
    } catch (err) {
      setError(whyFailed(err, "Couldn't save."));
    } finally {
      setSavingFamily(false);
    }
  }

  async function handleSaveMember() {
    if (!name.trim()) {
      setError("Please enter a name.");
      return;
    }
    if (phoneNow.refused) {
      setError(phoneNow.note);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const payload = {
        name: name.trim(),
        relation: relation.trim(),
        city: city.trim(),
        phone: phoneNow.send,
        country,
        timezone,
        preferredLang,
        targetEveryDays,
        voiceGender,
        bio: bio.trim(),
        role: isReal && role && editingId !== session.memberId ? role : undefined,
      };

      const res = editingId
        ? await fetchAs(session.memberId, `/api/members/${editingId}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          })
        : await fetchAs(session.memberId, "/api/members", {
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
      setError(whyFailed(err, "Couldn't save."));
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
      const res = await fetchAs(session.memberId, "/api/links", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ memberId: m.id, reset: Boolean(m.hasLink) }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || "Could not make the link");
      setMadeLink({ memberId: m.id, url: window.location.origin + d.link });
      onMembersChanged(d.members, `New link for ${m.name}`);
    } catch (err) {
      setError(whyFailed(err, "Couldn't make the link."));
    } finally {
      setLinkBusy(false);
    }
  }

  async function handleDeleteMember(id: string, memberName: string) {
    setError(null);
    try {
      const res = await fetchAs(session.memberId, `/api/members/${id}`, { method: "DELETE" });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || "Could not remove member");
      setConfirmDeleteId(null);
      onMembersChanged(d.members, `Removed ${memberName}`);
    } catch (err) {
      setError(whyFailed(err, "Couldn't remove them."));
    }
  }

  // Beside the form's Save button when the form is open, or it would be off the screen
  const errorBox = error && (
    <Problem key={tries} className="mb-3 rounded-xl bg-[#C2522D]/10 px-3 py-2 text-[#9F3E1E]">{error}</Problem>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-[#231A14]/45 backdrop-blur-[2px] md:items-center md:p-4">
      <div className="no-scrollbar max-h-[88dvh] w-full max-w-[430px] overflow-y-auto rounded-t-3xl border border-[#E8DCCA] bg-[#FAF5EC] p-5 shadow-2xl md:rounded-3xl">
        <div className="mb-4 flex items-start justify-between">
          <div>
            <p className="flex items-center gap-1.5 text-[11px] font-medium text-[#2F6B55]">
              <Users className="h-3.5 w-3.5" />
              Family circle
            </p>
            <h2 className="font-display text-2xl font-semibold text-[#231A14]">
              {isReal ? "Manage People" : "Sample people"}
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
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[#6E5B4B] hover:bg-[#E8DCCA]/60"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Rename Family Circle */}
        {isReal ? (
          <div className="mb-4 rounded-2xl border border-[#E8DCCA] bg-[#FFFBF4] p-3">
            <label className="mb-1 block text-[11px] font-medium text-[#6E5B4B]">
              Family name
            </label>
            <div className="flex gap-2">
              <input
                value={familyName}
                onChange={(e) => setFamilyName(e.target.value)}
                aria-label="Family name"
                className="min-h-11 min-w-0 flex-1 rounded-xl border border-[#E8DCCA] bg-[#FAF5EC] px-3 text-base font-medium focus:border-[#2F6B55] focus:outline-none"
              />
              <button
                type="button"
                onClick={handleSaveFamilyName}
                disabled={savingFamily}
                className="min-h-11 rounded-xl bg-[#231A14] px-4 text-xs font-semibold text-[#FAF5EC]"
              >
                {savingFamily ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Save"}
              </button>
            </div>
          </div>
        ) : (
          <p className="mb-4 text-sm text-[#4E3F33]">
            This sample can&apos;t be changed. In your own family you can add people and choose how often to call them.
          </p>
        )}

        {!formOpen && errorBox}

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
                      {!isReal && <strong className="text-[#6B4212]">Sample · </strong>}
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

                {isReal && (
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => startEdit(m)}
                      aria-label={`Edit ${m.name}`}
                      className="flex h-11 w-11 items-center justify-center rounded-lg text-[#6E5B4B] hover:bg-[#E8DCCA]/70"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    {m.id === session.memberId ? null : confirmDeleteId === m.id ? (
                      <button
                        type="button"
                        onClick={() => handleDeleteMember(m.id, m.name)}
                        className="min-h-11 rounded-lg bg-[#C2522D] px-3 text-xs font-bold text-white"
                      >
                        Remove?
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(m.id)}
                        aria-label={`Delete ${m.name}`}
                        className="flex h-11 w-11 items-center justify-center rounded-lg text-[#6E5B4B] hover:bg-[#C2522D]/10 hover:text-[#C2522D]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                )}
              </div>

              {isReal && (
                <div className="mt-2 flex items-center justify-between gap-2 border-t border-[#E8DCCA] pt-2">
                  <span className="text-xs text-[#6E5B4B]">{ROLE_LABELS[m.role || ""]}</span>
                  <button
                    type="button"
                    onClick={() => handleLink(m)}
                    disabled={linkBusy}
                    className={`inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold disabled:opacity-60 ${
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
                  {m.id !== session.memberId && (
                    <p className="mt-1.5 font-semibold">Opening it on this phone signs this phone out.</p>
                  )}
                  <LinkBox key={madeLink.url} url={madeLink.url} label={`Private link for ${m.name}`} />
                </div>
              )}
            </div>
          ))}
        </div>

        {/* Add / Edit Form */}
        {formOpen ? (
          <div className="mt-4 space-y-2.5 rounded-2xl border border-[#2F6B55]/35 bg-[#FFFBF4] p-3.5">
            <p className="text-xs font-bold text-[#2F6B55]">
              {editingId ? "Edit family member" : "Add family member"}
            </p>
            <label className={LABEL}>
              Name
              <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" className={FIELD} />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className={LABEL}>
                Relation
                <input
                  value={relation}
                  onChange={(e) => setRelation(e.target.value)}
                  placeholder="Uncle"
                  className={FIELD}
                />
              </label>
              <label className={LABEL}>
                City
                <input
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="Hubballi"
                  className={FIELD}
                />
              </label>
            </div>
            <label className={LABEL}>
              Country they live in
              <select value={country} onChange={(e) => chooseCountry(e.target.value)} className={FIELD}>
                <option value="">Not chosen</option>
                {COUNTRIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label className={LABEL}>
              Time zone
              <select value={timezone} onChange={(e) => chooseZone(e.target.value)} className={FIELD}>
                <option value="">Not chosen</option>
                {timezone && !nearZones.includes(timezone) && (
                  <option value={timezone}>{zoneLabel(timezone)}</option>
                )}
                {nearZones.length > 0 && (
                  <optgroup label={COUNTRIES.find((c) => c.code === country)?.name}>
                    {nearZones.map((z) => (
                      <option key={z} value={z}>
                        {zoneLabel(z)}
                      </option>
                    ))}
                  </optgroup>
                )}
                <optgroup label="All time zones">
                  {allZones
                    .filter((z) => z !== timezone && !nearZones.includes(z))
                    .map((z) => (
                      <option key={z} value={z}>
                        {zoneLabel(z)}
                      </option>
                    ))}
                </optgroup>
              </select>
            </label>
            {zoneCleared && (
              <p role="status" className="text-sm text-[#9F3E1E]">
                The country changed, so we cleared the time zone. Please choose again.
              </p>
            )}
            <button
              type="button"
              onClick={() => chooseZone(Intl.DateTimeFormat().resolvedOptions().timeZone)}
              className="min-h-11 w-full rounded-xl border border-[#2F6B55]/50 px-3 text-sm font-semibold text-[#2F6B55]"
            >
              My time zone is the same
            </button>
            <label className={LABEL}>
              Phone (optional)
              <input
                type="tel"
                value={phone}
                onChange={(e) => {
                  setPhone(e.target.value);
                  setError(null);
                }}
                placeholder="+"
                aria-describedby="phone-check"
                className={FIELD}
              />
            </label>
            <p
              id="phone-check"
              aria-live="polite"
              className={`text-sm ${phoneNow.ok ? "font-semibold text-[#2F6B55]" : "text-[#6E5B4B]"}`}
            >
              {phoneNow.note}
            </p>
            <label className={LABEL}>
              Language
              <select
                value={preferredLang}
                onChange={(e) => setPreferredLang(e.target.value as SupportedLang)}
                className={FIELD}
              >
                {LANGUAGE_LIST.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.nativeLabel}
                  </option>
                ))}
              </select>
            </label>
            <label className={LABEL}>
              How often to call
              <select
                value={targetEveryDays}
                onChange={(e) => setTargetEveryDays(Number(e.target.value))}
                className={FIELD}
              >
                <option value={2}>Every 2 days</option>
                <option value={3}>Every 3 days</option>
                <option value={4}>Every 4 days</option>
                <option value={7}>Every week</option>
                <option value={14}>Every 2 weeks</option>
              </select>
            </label>
            <label className={LABEL}>
              Voice that reads for them
              <select
                value={voiceGender}
                onChange={(e) => setVoiceGender(e.target.value as "female" | "male")}
                className={FIELD}
              >
                <option value="female">Female voice</option>
                <option value="male">Male voice</option>
              </select>
            </label>
            <label className={LABEL}>
              About them
              <input
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                placeholder="Loves cricket, morning walks"
                className={FIELD}
              />
            </label>
            {isReal && editingId !== session.memberId && (
              <label className={LABEL}>
                What their private link lets them do
                <select value={role} onChange={(e) => setRole(e.target.value as Role)} className={FIELD}>
                  <option value="" disabled>
                    Choose one
                  </option>
                  <option value="caller">{ROLE_LABELS.caller}</option>
                  <option value="elder">{ROLE_LABELS.elder}</option>
                </select>
              </label>
            )}
            {errorBox}
            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={handleSaveMember}
                disabled={saving}
                className="flex flex-1 items-center justify-center gap-1.5 min-h-12 rounded-xl bg-[#2F6B55] text-sm font-semibold text-white"
              >
                {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                {editingId ? "Save Changes" : "Add to Circle"}
              </button>
              <button
                type="button"
                onClick={resetForm}
                className="min-h-12 rounded-xl border border-[#E8DCCA] px-4 text-sm font-semibold text-[#6E5B4B]"
              >
                Cancel
              </button>
            </div>
          </div>
        ) : isReal && (
          <button
            type="button"
            onClick={() => {
              resetForm();
              setShowAdd(true);
            }}
            className="mt-4 flex w-full items-center justify-center gap-1.5 rounded-2xl border border-dashed border-[#2F6B55]/50 bg-[#FFFBF4] min-h-12 text-xs font-semibold text-[#2F6B55] hover:bg-[#2F6B55]/5"
          >
            <Plus className="h-4 w-4" />
            Add Family Member
          </button>
        )}
      </div>
    </div>
  );
}
