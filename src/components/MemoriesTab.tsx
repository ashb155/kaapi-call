"use client";

import React, { useEffect, useState } from "react";
import {
  Camera,
  FileText,
  ImagePlus,
  Loader2,
  Mic,
  Pencil,
  Printer,
  Square,
  Volume2,
  X,
  Trash2,
} from "lucide-react";
import { LANGUAGES } from "@/lib/languages";
import { longest } from "@/lib/note-length";
import { playAudioUrl, playBase64Audio, speakFallback } from "@/lib/audio";
import { fetchAs, newId, sendForm, useGone, whyFailed } from "@/lib/drafts";
import { onlyHere, useUnsent } from "@/lib/phone-store";
import { dropStory, isSendingStory, sendStory, waitingStories, type UnsentStory } from "@/lib/story-box";
import { translateOnce } from "@/lib/translate-once";
import { clock, recordClip, useRecorder } from "@/lib/use-recorder";
import { MemoryIllustration } from "./MemoryIllustrations";
import { SAMPLE_TAG } from "./RadarCard";
import type { FamilyMember, MemoryItem, SupportedLang } from "@/lib/types";

interface MemoriesTabProps {
  meId: string;
  canChange: boolean; // a real family. A sample's cards are only looked at.
  memories: MemoryItem[];
  members: FamilyMember[];
  displayLang: SupportedLang;
  seniorMode: boolean;
  onMemoriesUpdated: (memories: MemoryItem[], toastMsg: string) => void;
  onDeleteMemory: (memoryId: string) => void;
  onError?: (msg: string) => void;
}

const FIELD = "min-h-11 w-full min-w-0 rounded-xl border border-[#E8DCCA] bg-[#FFFBF4] px-3 py-2 text-sm focus:border-[#2F6B55] focus:outline-none";
const SMALL = "inline-flex min-h-11 items-center gap-1 rounded-xl px-3 text-xs font-semibold disabled:opacity-60";

/** Plays a recording that is only on this phone. */
function KeptAudio({ blob }: { blob: Blob }) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    const made = URL.createObjectURL(blob);
    setUrl(made);
    return () => URL.revokeObjectURL(made);
  }, [blob]);
  return <audio src={url} controls className="mt-2 h-11 w-full" />;
}

export function MemoriesTab({
  meId,
  canChange,
  memories,
  members,
  displayLang,
  seniorMode,
  onMemoriesUpdated,
  onDeleteMemory,
  onError,
}: MemoriesTabProps) {
  useUnsent();
  const gone = useGone();
  const recorder = useRecorder({ maxSeconds: longest(canChange ? "real" : "sample") }); // a story, like a note
  const [uploadOpen, setUploadOpen] = useState(false);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [recordingId, setRecordingId] = useState<string | null>(null);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [confirmMemId, setConfirmMemId] = useState<string | null>(null);
  const [dynamicPrompts, setDynamicPrompts] = useState<Record<string, string>>({});
  const [dynamicStories, setDynamicStories] = useState<Record<string, string>>({});

  // Upload photo form state
  const [title, setTitle] = useState("");
  const [yearLabel, setYearLabel] = useState("");
  const [placeLabel, setPlaceLabel] = useState("");
  const [memberId, setMemberId] = useState("");
  const [hasText, setHasText] = useState(false);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [creatingMemory, setCreatingMemory] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  // Filter + inline edit + printable keepsake state
  const [searchMem, setSearchMem] = useState("");
  const [filterMemPerson, setFilterMemPerson] = useState("");
  const [editingMemId, setEditingMemId] = useState<string | null>(null);
  const [editMemTitle, setEditMemTitle] = useState("");
  const [editMemYear, setEditMemYear] = useState("");
  const [editMemPlace, setEditMemPlace] = useState("");
  const [editMemMemberId, setEditMemMemberId] = useState("");
  const [savingMemEdit, setSavingMemEdit] = useState(false);
  const [editMemError, setEditMemError] = useState<string | null>(null);
  const [printMemId, setPrintMemId] = useState<string | null>(null);

  const memberMap = new Map(members.map((m) => [m.id, m]));
  const waiting = waitingStories(meId);
  const orphans = waiting.filter((s) => !memories.some((m) => m.id === s.memoryId));
  const filteredMemories = memories.filter((mem) => {
    if (filterMemPerson && mem.memberId !== filterMemPerson) return false;
    const q = searchMem.trim().toLowerCase();
    if (!q) return true;
    const name = memberMap.get(mem.memberId)?.name.toLowerCase() ?? "";
    return (
      mem.title.toLowerCase().includes(q) ||
      (mem.yearLabel || "").toLowerCase().includes(q) ||
      (mem.placeLabel || "").toLowerCase().includes(q) ||
      (mem.extractedText || "").toLowerCase().includes(q) ||
      (mem.storyTranscript || "").toLowerCase().includes(q) ||
      name.includes(q)
    );
  });

  function startEditMemory(mem: MemoryItem) {
    setEditingMemId(mem.id);
    setEditMemTitle(mem.title);
    setEditMemYear(mem.yearLabel || "");
    setEditMemPlace(mem.placeLabel || "");
    setEditMemMemberId(mem.memberId);
    setEditMemError(null);
  }

  async function saveEditMemory(id: string) {
    if (!editMemTitle.trim()) return setEditMemError("Give this memory a title.");
    setSavingMemEdit(true);
    setEditMemError(null);
    try {
      const res = await fetchAs(meId, `/api/memory/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: editMemTitle.trim(),
          yearLabel: editMemYear.trim(),
          placeLabel: editMemPlace.trim(),
          memberId: editMemMemberId,
        }),
      });
      const d = await res.json();
      if (!res.ok || !Array.isArray(d.memories)) throw new Error(d.error || "Could not update memory.");
      onMemoriesUpdated(d.memories, "Memory updated");
      setEditingMemId(null);
    } catch (err) {
      setEditMemError(err instanceof Error ? err.message : "The memory wasn't updated. Please try again.");
    } finally {
      setSavingMemEdit(false);
    }
  }

  function printKeepsake(id: string) {
    setPrintMemId(id);
    document.body.classList.add("printing-memory");
    const cleanup = () => {
      document.body.classList.remove("printing-memory");
      setPrintMemId(null);
      window.removeEventListener("afterprint", cleanup);
    };
    window.addEventListener("afterprint", cleanup);
    window.setTimeout(() => window.print(), 60);
  }

  // The sample's cards were written in three languages only. A real family's question is in all of them, and
  // its story is shown as it was said when there is no translation.
  useEffect(() => {
    if (canChange || displayLang === "en-IN" || displayLang === "hi-IN" || displayLang === "kn-IN") return;
    memories.slice(0, 6).forEach((mem) => {
      const pKey = `${mem.id}:p:${displayLang}`;
      if (!mem.interviewPrompt[displayLang] && !dynamicPrompts[pKey]) {
        translateOnce(mem.interviewPrompt["en-IN"], "en-IN", displayLang)
          .then((translated) => setDynamicPrompts((prev) => ({ ...prev, [pKey]: translated })))
          .catch(() => {});
      }

      const sKey = `${mem.id}:s:${displayLang}`;
      const baseStory = mem.storyTranslations?.["en-IN"] || mem.storyTranscript;
      if (baseStory && !mem.storyTranslations?.[displayLang] && !dynamicStories[sKey]) {
        translateOnce(
          baseStory,
          mem.storyTranslations?.["en-IN"] ? "en-IN" : mem.storyLanguage || "auto",
          displayLang
        )
          .then((translated) => setDynamicStories((prev) => ({ ...prev, [sKey]: translated })))
          .catch(() => {});
      }
    });
  }, [displayLang, memories]);

  async function speakStory(
    id: string,
    text: string,
    lang: SupportedLang,
    gender: "female" | "male" = "female"
  ) {
    setSpeakingId(id);
    try {
      const res = await fetchAs(meId, "/api/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text,
          language: lang,
          pace: seniorMode ? 0.88 : 0.95,
          gender,
        }),
      });
      const data = await res.json();
      if (gone.current) return;
      if (data.audioUrl) {
        playAudioUrl(data.audioUrl, () => setSpeakingId(null));
        return;
      }
      if (data.audioBase64) {
        playBase64Audio(data.audioBase64, () => setSpeakingId(null));
        return;
      }
      speakFallback(text, lang, seniorMode ? 0.86 : 0.95, () => setSpeakingId(null));
    } catch {
      if (!gone.current) speakFallback(text, lang, 0.95, () => setSpeakingId(null));
    }
  }

  function handlePhotoSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setPhotoFile(file);
    const reader = new FileReader();
    reader.onload = () => setPhotoPreview(String(reader.result));
    reader.readAsDataURL(file);
  }

  async function handleCreateMemory(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) {
      setUploadError("Give this photo or letter a short title.");
      return;
    }
    setCreatingMemory(true);
    setUploadError(null);
    try {
      const fd = new FormData();
      if (photoFile) fd.append("file", photoFile, photoFile.name);
      fd.append("title", title.trim());
      fd.append("yearLabel", yearLabel.trim());
      fd.append("placeLabel", placeLabel.trim());
      fd.append("memberId", memberMap.has(memberId) ? memberId : members[0].id);
      fd.append("hasTextHint", String(hasText && photoFile !== null));

      const data = await sendForm(meId, "/api/memory", fd, photoFile);
      if (!Array.isArray(data.memories)) throw new Error("The memory wasn't saved. Please try again.");
      onMemoriesUpdated(data.memories, data.reason ?? "Memory saved.");

      // reset
      setTitle("");
      setYearLabel("");
      setPlaceLabel("");
      setHasText(false);
      setPhotoFile(null);
      setPhotoPreview(null);
      setUploadOpen(false);
    } catch (err) {
      setUploadError(whyFailed(err, "The memory wasn't saved."));
    } finally {
      setCreatingMemory(false);
    }
  }

  // Someone deleted the card while I was telling its story. Its Stop button is gone, so stop and keep what was said.
  const cardGone = recordingId !== null && !memories.some((m) => m.id === recordingId);
  useEffect(() => {
    if (cardGone) recorder.stop();
  }, [cardGone]);

  async function send(story: UnsentStory) {
    try {
      const answer = await sendStory(story);
      if (answer) onMemoriesUpdated(answer.memories, answer.reason ?? "Story saved.");
    } catch (err) {
      onError?.(`${whyFailed(err, "The story wasn't sent.")} Your recording is kept on this phone.`);
    }
  }

  /** Records until Stop, or until this tab or the app is left. What was recorded is kept either way. */
  async function record(memoryId: string) {
    setRecordingId(memoryId);
    const clip = await recordClip(recorder);
    setRecordingId(null);
    if (recorder.error) {
      onError?.(
        recorder.error === "blocked"
          ? "The microphone is blocked. Allow it in your browser settings, then tap record again. Nothing was saved."
          : "No microphone is working here. Nothing was saved."
      );
    } else if (clip?.brief) onError?.("That was too short. Nothing was saved.");
    else if (clip) await send({ id: newId(), meId, memoryId, audioBlob: clip.blob });
  }

  async function retry(memoryId: string) {
    setRetryingId(memoryId);
    try {
      const fd = new FormData();
      fd.append("memoryId", memoryId);
      fd.append("retry", "1");
      const data = await sendForm(meId, "/api/memory-story", fd);
      onMemoriesUpdated(data.memories, data.reason ?? "The words are written out now.");
    } catch (err) {
      onError?.(whyFailed(err, "Couldn't try again."));
    } finally {
      setRetryingId(null);
    }
  }

  const waitingBox = (story: UnsentStory, why: string, canSend: boolean) => (
    <div key={story.id} className="rounded-2xl border border-[#C2522D]/30 bg-[#C2522D]/[0.06] p-3">
      <p className="text-xs text-[#231A14]">
        {isSendingStory(story.id) ? "Saving your recording..." : why}
        {onlyHere(story.id) && " Keep this page open, or it is lost."}
      </p>
      <KeptAudio blob={story.audioBlob} />
      {!isSendingStory(story.id) && (
        <div className="mt-2 flex flex-wrap gap-2">
          {canSend && (
            <button type="button" onClick={() => send(story)} className={`${SMALL} bg-[#C2522D] text-white`}>
              Send again
            </button>
          )}
          <button type="button" onClick={() => dropStory(story.id)} className={`${SMALL} bg-[#E8DCCA]/70 text-[#231A14]`}>
            Remove recording
          </button>
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-4 pb-6">
      <div className="flex items-end justify-between px-0.5">
        <div>
          <p className="text-[11px] font-medium text-[#2F6B55]">
            Evergreen archive
          </p>
          <h2 className="font-display text-2xl font-semibold text-[#231A14]">
            Memory Wall
          </h2>
        </div>
        {canChange && members.length > 0 && (
          <button
            type="button"
            onClick={() => setUploadOpen(true)}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-[#231A14] px-3.5 text-xs font-semibold text-[#FAF5EC] transition hover:bg-[#3A281E]"
          >
            <ImagePlus className="h-3.5 w-3.5" />
            Add Photo
          </button>
        )}
      </div>

      {orphans.map((story) => waitingBox(story, "A story you recorded is for a memory card that was removed.", false))}

      {memories.length === 0 && (
        <p className="rounded-2xl border border-dashed border-[#CBB89D] bg-[#FFFBF4] p-5 text-center text-sm text-[#6E5B4B]">
          No memories yet. Add an old photo or letter, then record the story behind it.
        </p>
      )}

      {memories.length > 1 && (
        <div className="flex gap-2">
          <input
            value={searchMem}
            onChange={(e) => setSearchMem(e.target.value)}
            placeholder="Search title, year, place, or text..."
            aria-label="Search memories"
            className={`${FIELD} flex-1`}
          />
          <select
            value={filterMemPerson}
            onChange={(e) => setFilterMemPerson(e.target.value)}
            aria-label="Filter memories by person"
            className="min-h-11 rounded-xl border border-[#E8DCCA] bg-[#FFFBF4] px-2.5 text-xs font-medium text-[#231A14]"
          >
            <option value="">All</option>
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name.split(" ")[0]}
              </option>
            ))}
          </select>
        </div>
      )}

      {memories.length > 0 && filteredMemories.length === 0 && (
        <p className="rounded-2xl border border-[#E8DCCA] bg-[#FFFBF4] p-4 text-center text-xs text-[#6E5B4B]">
          No memories match this filter.
        </p>
      )}

      {/* Polaroid Memory Cards */}
      <div className="space-y-4">
        {filteredMemories.map((mem) => {
          const member = memberMap.get(mem.memberId);
          const name = member?.name.split(" ")[0];
          const sample = Boolean(mem.illustrationKey);
          const promptText =
            dynamicPrompts[`${mem.id}:p:${displayLang}`] ||
            mem.interviewPrompt[displayLang] ||
            mem.interviewPrompt["en-IN"];
          const translated = dynamicStories[`${mem.id}:s:${displayLang}`] || mem.storyTranslations?.[displayLang];
          const words = translated || mem.storyTranscript;
          const wordsLang = translated ? displayLang : mem.storyLanguage;
          const spoken = mem.storyLanguage ? LANGUAGES[mem.storyLanguage].nativeLabel : "";
          const hasStory = Boolean(mem.storyAudioUrl || mem.storyTranscript);
          const mine = waiting.filter((s) => s.memoryId === mem.id && s.id !== mem.storyId);
          const isRecording = recordingId === mem.id;
          const when = [mem.yearLabel, mem.placeLabel].filter(Boolean).join(" · ");
          const readAloud = words && wordsLang && (
            <button
              type="button"
              onClick={() => speakStory(mem.id, words, wordsLang, member?.voiceGender || "female")}
              className={`${SMALL} shrink-0 bg-[#2F6B55] text-white`}
            >
              {speakingId === mem.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <Volume2 className="h-3 w-3" />}
              Read by the app
            </button>
          );
          const player = mem.storyAudioUrl && <audio src={mem.storyAudioUrl} controls className="mt-2 h-11 w-full" />;

          return (
            <article
              key={mem.id}
              data-print-memory={printMemId === mem.id ? "true" : undefined}
              className="rounded-2xl border border-[#E8DCCA] bg-[#FFFBF4] p-3.5"
            >
              {/* Photo or vintage illustration */}
              {mem.imageUrl ? (
                <div className="relative h-48 w-full overflow-hidden rounded-xl border border-[#E8DCCA]">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={mem.imageUrl}
                    alt={mem.title}
                    className="h-full w-full object-cover"
                  />
                  {when && (
                    <span className="absolute bottom-2 left-2 rounded-full bg-[#231A14]/85 px-2.5 py-0.5 text-[10px] font-semibold text-[#FAF5EC]">
                      {when}
                    </span>
                  )}
                </div>
              ) : mem.illustrationKey ? (
                <MemoryIllustration variant={mem.illustrationKey} />
              ) : null}

              <div className="mt-3 space-y-2.5 px-1">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 break-words">
                    <h3 className={`font-display font-semibold text-[#231A14] ${seniorMode ? "text-xl" : "text-lg"}`}>
                      {mem.title}
                    </h3>
                    <p className="text-[11px] text-[#6E5B4B]">
                      {[when, `with ${name || "Family"}`].filter(Boolean).join(" · ")}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {sample ? (
                      <span className={SAMPLE_TAG}>Sample</span>
                    ) : mem.docAiStatus === "parsed" && mem.extractedText ? (
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#D99429]/15 px-2 py-0.5 text-[10px] font-semibold text-[#8A5A10]">
                        <FileText className="h-3 w-3" />
                        Vision OCR
                      </span>
                    ) : mem.imageUrl ? (
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#E8DCCA]/70 px-2 py-0.5 text-[10px] font-medium text-[#6E5B4B]">
                        <Camera className="h-3 w-3" />
                        Photo
                      </span>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => printKeepsake(mem.id)}
                      aria-label="Print keepsake postcard"
                      title="Print or save keepsake postcard"
                      className="print-hide flex h-11 w-11 items-center justify-center rounded-xl text-[#6E5B4B] hover:bg-[#E8DCCA]/50 hover:text-[#231A14]"
                    >
                      <Printer className="h-3.5 w-3.5" />
                    </button>
                    {canChange && (
                      <button
                        type="button"
                        onClick={() => startEditMemory(mem)}
                        aria-label="Edit memory details"
                        title="Edit memory"
                        className="print-hide flex h-11 w-11 items-center justify-center rounded-xl text-[#6E5B4B] hover:bg-[#E8DCCA]/50 hover:text-[#231A14]"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                    )}
                    {!canChange ? null : confirmMemId === mem.id ? (
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmMemId(null);
                          onDeleteMemory(mem.id);
                        }}
                        className="print-hide min-h-11 rounded-xl bg-[#C2522D] px-3 text-xs font-bold text-white"
                      >
                        Delete?
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmMemId(mem.id)}
                        aria-label="Delete memory"
                        className="print-hide flex h-11 w-11 items-center justify-center rounded-xl text-[#6E5B4B] hover:bg-[#C2522D]/10 hover:text-[#9F3E1E]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Inline Edit Memory form */}
                {editingMemId === mem.id && (
                  <div className="print-hide space-y-2 rounded-xl border border-[#DFC9A6] bg-[#FAF6EE] p-3">
                    <input
                      value={editMemTitle}
                      onChange={(e) => setEditMemTitle(e.target.value)}
                      maxLength={120}
                      placeholder="Memory title"
                      aria-label="Memory title"
                      className={FIELD}
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        value={editMemYear}
                        onChange={(e) => setEditMemYear(e.target.value)}
                        maxLength={40}
                        placeholder="Year (e.g. 1998)"
                        aria-label="Year"
                        className={FIELD}
                      />
                      <input
                        value={editMemPlace}
                        onChange={(e) => setEditMemPlace(e.target.value)}
                        maxLength={80}
                        placeholder="Place"
                        aria-label="Place"
                        className={FIELD}
                      />
                    </div>
                    <select
                      value={editMemMemberId}
                      onChange={(e) => setEditMemMemberId(e.target.value)}
                      aria-label="Person in memory"
                      className={FIELD}
                    >
                      {members.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name}
                        </option>
                      ))}
                    </select>
                    {editMemError && <p className="text-xs font-semibold text-[#9F3E1E]">{editMemError}</p>}
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => saveEditMemory(mem.id)}
                        disabled={savingMemEdit}
                        className={`${SMALL} flex-1 justify-center bg-[#2F6B55] text-white`}
                      >
                        {savingMemEdit ? "Saving..." : "Save"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingMemId(null)}
                        className={`${SMALL} bg-[#E8DCCA]/70 text-[#231A14]`}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}

                {/* OCR text read from card/letter */}
                {mem.extractedText && (
                  <div className="rounded-xl border border-dashed border-[#D9C4A4] bg-[#FBF4E6] px-3 py-2">
                    <p className="text-[10px] font-medium text-[#8A5A10]">
                      {sample ? "Sample text of the card" : "Read from print / handwriting"}
                    </p>
                    <p className="mt-1 whitespace-pre-line break-words text-xs leading-relaxed text-[#3A281A]">
                      {mem.extractedText}
                    </p>
                  </div>
                )}
                {mem.docAiStatus === "failed" && (
                  <p className="text-[11px] text-[#9F3E1E]">The writing on it couldn&apos;t be read.</p>
                )}

                {/* Interview Prompt */}
                <div className="rounded-xl bg-[#FAF5EC] p-3">
                  <p className="text-[11px] font-medium text-[#9F3E1E]">
                    Ask {name || "them"}
                  </p>
                  <p className={`mt-1 leading-relaxed text-[#231A14] ${seniorMode ? "text-sm" : "text-xs"}`}>
                    &ldquo;{promptText}&rdquo;
                  </p>
                </div>

                {/* Pinned Voice Story */}
                {hasStory && (
                  <div className="rounded-2xl border border-[#2F6B55]/25 bg-[#2F6B55]/[0.06] p-3">
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <span className="text-[11px] font-medium text-[#2F6B55]">
                        {sample ? "Sample story, AI voice" : "Recorded story"}
                        {spoken && ` · ${spoken}`}
                      </span>
                      {sample && readAloud}
                    </div>
                    {!sample && player}
                    {words ? (
                      <>
                        {!sample && translated && wordsLang !== mem.storyLanguage && (
                          <p className="mt-2 text-[10px] font-medium text-[#6E5B4B]">Translation</p>
                        )}
                        {!sample && !translated && wordsLang !== displayLang && (
                          <p className="mt-2 text-[10px] font-medium text-[#6E5B4B]">
                            Not translated. These are the words as spoken{spoken && `, in ${spoken}`}.
                          </p>
                        )}
                        <p
                          lang={wordsLang}
                          className={`mt-1 break-words leading-relaxed text-[#231A14] ${seniorMode ? "text-sm" : "text-xs"}`}
                        >
                          {words}
                        </p>
                        {!sample && <div className="mt-2">{readAloud}</div>}
                      </>
                    ) : (
                      <>
                        <p className="mt-2 text-xs text-[#231A14]">The words of this recording aren&apos;t written out.</p>
                        {canChange && (
                          <button
                            type="button"
                            onClick={() => retry(mem.id)}
                            disabled={retryingId === mem.id}
                            className={`${SMALL} mt-2 bg-[#2F6B55] text-white`}
                          >
                            {retryingId === mem.id && <Loader2 className="h-3 w-3 animate-spin" />}
                            Try again
                          </button>
                        )}
                      </>
                    )}
                    {sample && player}
                  </div>
                )}

                {mine.map((story) =>
                  hasStory
                    ? waitingBox(story, "This card already has a story, so yours wasn't saved on it.", false)
                    : waitingBox(story, "Not sent yet. Your recording is on this phone.", true)
                )}

                {canChange && (isRecording || (!hasStory && !mine.length)) && (
                  <button
                    type="button"
                    onClick={() => (isRecording ? recorder.stop() : record(mem.id))}
                    disabled={recordingId !== null && !isRecording}
                    className={`flex w-full items-center min-h-11 justify-center gap-2 rounded-xl font-semibold text-white transition disabled:opacity-60 ${
                      isRecording
                        ? "bg-[#9F3E1E]"
                        : "bg-[#C2522D] hover:bg-[#9F3E1E]"
                    } ${seniorMode ? "py-3.5 text-base" : "py-2.5 text-xs"}`}
                  >
                    {isRecording ? (
                      <>
                        <Square className="h-4 w-4 fill-current" />
                        Stop and save story · {clock(recorder.seconds)}
                      </>
                    ) : (
                      <>
                        <Mic className="h-4 w-4" />
                        Record {name || "Family"}&apos;s Story
                      </>
                    )}
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </div>

      {/* Upload Photo / Letter. A modal dialog keeps the focus inside and closes on Escape. */}
      {uploadOpen && (
        <dialog
          ref={(box) => {
            if (box && !box.open) box.showModal();
          }}
          onClose={() => setUploadOpen(false)}
          aria-labelledby="memory-form-title"
          className="m-auto mb-0 max-h-[92dvh] w-full max-w-[430px] overflow-y-auto rounded-t-3xl border border-[#E8DCCA] bg-[#FAF5EC] p-5 shadow-2xl backdrop:bg-[#231A14]/45 md:mb-auto md:rounded-3xl"
        >
          <div className="mb-4 flex items-start justify-between">
            <div>
              <p className="text-[11px] font-medium text-[#2F6B55]">
                Memory wall
              </p>
              <h3 id="memory-form-title" className="font-display text-2xl font-semibold text-[#231A14]">
                Add Old Photo or Letter
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setUploadOpen(false)}
              aria-label="Close"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[#6E5B4B] hover:bg-[#E8DCCA]/60"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <form onSubmit={handleCreateMemory} className="space-y-2.5">
            <label className="relative flex h-28 w-full cursor-pointer flex-col items-center justify-center overflow-hidden rounded-2xl border border-dashed border-[#CBB89D] bg-[#FFFBF4] text-center text-[#6E5B4B] focus-within:border-[#2F6B55] hover:border-[#2F6B55]">
              {photoPreview ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={photoPreview} alt="Preview" className="h-full w-full object-cover" />
              ) : (
                <>
                  <ImagePlus className="mb-1 h-6 w-6 text-[#2F6B55]" />
                  <span className="text-xs font-semibold">Tap to pick a photo or scanned letter</span>
                  <span className="text-[10px]">JPG, PNG or WebP. You can also save without one.</span>
                </>
              )}
              <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={handlePhotoSelected} />
            </label>

            <label className="block text-xs text-[#6E5B4B]">
              Title
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={120}
                placeholder="e.g. Nani's handwritten pickle recipe"
                className={FIELD}
              />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="block min-w-0 text-xs text-[#6E5B4B]">
                Year (optional)
                <input value={yearLabel} onChange={(e) => setYearLabel(e.target.value)} maxLength={60} className={FIELD} />
              </label>
              <label className="block min-w-0 text-xs text-[#6E5B4B]">
                Place (optional)
                <input value={placeLabel} onChange={(e) => setPlaceLabel(e.target.value)} maxLength={60} className={FIELD} />
              </label>
            </div>

            <label className="block text-xs text-[#6E5B4B]">
              Whose story is it?
              <select value={memberId} onChange={(e) => setMemberId(e.target.value)} className={FIELD}>
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({LANGUAGES[m.preferredLang].nativeLabel})
                  </option>
                ))}
              </select>
            </label>

            <label className="flex min-h-11 items-center gap-2 rounded-xl bg-[#FFFBF4] px-3 py-2 text-xs text-[#6E5B4B]">
              <input
                type="checkbox"
                checked={hasText}
                onChange={(e) => setHasText(e.target.checked)}
                className="h-4 w-4 shrink-0 accent-[#2F6B55]"
              />
              It has writing on it (Sarvam Vision reads it)
            </label>

            {uploadError && (
              <p role="alert" className="rounded-xl bg-[#C2522D]/10 px-3 py-2 text-xs text-[#9F3E1E]">
                {uploadError}
              </p>
            )}

            <button
              type="submit"
              disabled={creatingMemory}
              className="mt-2 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#2F6B55] py-3 text-sm font-semibold text-white transition hover:bg-[#245543] disabled:opacity-60"
            >
              {creatingMemory && <Loader2 className="h-4 w-4 animate-spin" />}
              {creatingMemory ? "Saving..." : "Save"}
            </button>
          </form>
        </dialog>
      )}
    </div>
  );
}
