"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Camera,
  FileText,
  ImagePlus,
  Loader2,
  Mic,
  Square,
  Volume2,
  X,
  Sparkles,
  Trash2,
} from "lucide-react";
import { LANGUAGES } from "@/lib/languages";
import { playAudioUrl, playBase64Audio, speakFallback } from "@/lib/audio";
import { MemoryIllustration } from "./MemoryIllustrations";
import type { FamilyMember, MemoryItem, SupportedLang } from "@/lib/types";

interface MemoriesTabProps {
  memories: MemoryItem[];
  members: FamilyMember[];
  displayLang: SupportedLang;
  seniorMode: boolean;
  appMode: "live" | "demo";
  onMemoriesUpdated: (memories: MemoryItem[], toastMsg: string) => void;
  onDeleteMemory: (memoryId: string) => void;
  onError?: (msg: string) => void;
}

export function MemoriesTab({
  memories,
  members,
  displayLang,
  seniorMode,
  appMode,
  onMemoriesUpdated,
  onDeleteMemory,
  onError,
}: MemoriesTabProps) {
  const [uploadOpen, setUploadOpen] = useState(false);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [recordingMemoryId, setRecordingMemoryId] = useState<string | null>(null);
  const [savingStoryId, setSavingStoryId] = useState<string | null>(null);
  const [confirmMemId, setConfirmMemId] = useState<string | null>(null);
  const [dynamicPrompts, setDynamicPrompts] = useState<Record<string, string>>({});
  const [dynamicStories, setDynamicStories] = useState<Record<string, string>>({});

  // Upload photo form state
  const [title, setTitle] = useState("");
  const [yearLabel, setYearLabel] = useState("2004");
  const [placeLabel, setPlaceLabel] = useState("");
  const [memberId, setMemberId] = useState(members[0]?.id || "ajji");
  const [hasTextHint, setHasTextHint] = useState(true);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [creatingMemory, setCreatingMemory] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const photoInputRef = useRef<HTMLInputElement | null>(null);

  const memberMap = new Map(members.map((m) => [m.id, m]));

  // Live on-demand translation for all 10 Indian languages on Memory Wall
  useEffect(() => {
    if (displayLang === "en-IN" || displayLang === "hi-IN" || displayLang === "kn-IN") return;
    let cancelled = false;
    memories.slice(0, 6).forEach((mem) => {
      const pKey = `${mem.id}:p:${displayLang}`;
      if (!mem.interviewPrompt[displayLang] && !dynamicPrompts[pKey]) {
        fetch("/api/translate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            text: mem.interviewPrompt["en-IN"],
            sourceLang: "en-IN",
            targetLang: displayLang,
          }),
        })
          .then((r) => r.json())
          .then((d) => {
            if (!cancelled && d.translatedText) {
              setDynamicPrompts((prev) => ({ ...prev, [pKey]: d.translatedText }));
            }
          })
          .catch(() => {});
      }

      const sKey = `${mem.id}:s:${displayLang}`;
      const baseStory = mem.storyTranslations?.["en-IN"] || mem.storyTranscript;
      if (baseStory && !mem.storyTranslations?.[displayLang] && !dynamicStories[sKey]) {
        fetch("/api/translate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            text: baseStory,
            sourceLang: mem.storyTranslations?.["en-IN"] ? "en-IN" : mem.storyLanguage || "auto",
            targetLang: displayLang,
          }),
        })
          .then((r) => r.json())
          .then((d) => {
            if (!cancelled && d.translatedText) {
              setDynamicStories((prev) => ({ ...prev, [sKey]: d.translatedText }));
            }
          })
          .catch(() => {});
      }
    });
    return () => {
      cancelled = true;
    };
  }, [displayLang, memories]);

  async function speakStory(
    id: string,
    text: string,
    lang: SupportedLang,
    gender: "female" | "male" = "female"
  ) {
    setSpeakingId(id);
    try {
      const res = await fetch("/api/tts", {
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
      speakFallback(text, lang, 0.95, () => setSpeakingId(null));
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

  async function handleCreateMemory() {
    if (!title.trim()) {
      setUploadError("Give this photo or letter a short title.");
      return;
    }
    setCreatingMemory(true);
    setUploadError(null);
    const m = memberMap.get(memberId) || members[0];
    try {
      const fd = new FormData();
      if (photoFile) fd.append("file", photoFile, photoFile.name);
      fd.append("title", title.trim());
      fd.append("yearLabel", yearLabel.trim() || "Old Print");
      fd.append("placeLabel", placeLabel.trim() || "Family Home");
      fd.append("memberId", m.id);
      fd.append("memberName", m.name.split(" ")[0]);
      fd.append("language", m.preferredLang);
      fd.append("hasTextHint", String(hasTextHint));

      const res = await fetch("/api/memory", { method: "POST", body: fd });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not create memory");

      onMemoriesUpdated(
        data.memories || [data.memory, ...memories],
        "Memory saved to database! Record a voice story anytime."
      );

      // reset
      setTitle("");
      setPlaceLabel("");
      setPhotoFile(null);
      setPhotoPreview(null);
      setUploadOpen(false);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setCreatingMemory(false);
    }
  }

  async function startStoryRecording(memoryId: string) {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" });
        setRecordingMemoryId(null);
        setSavingStoryId(memoryId);
        try {
          const fd = new FormData();
          fd.append("memoryId", memoryId);
          fd.append("file", blob, "memory-story.webm");
          fd.append("language", "unknown");
          const res = await fetch("/api/memory-story", { method: "POST", body: fd });
          const data = await res.json();
          if (res.ok && Array.isArray(data.memories)) {
            onMemoriesUpdated(data.memories, "Voice story saved permanently onto Memory Wall!");
          } else {
            onError?.(data.error || "Could not save voice story.");
          }
        } catch {
          onError?.("Network error while saving voice story.");
        } finally {
          setSavingStoryId(null);
        }
      };
      recorderRef.current = recorder;
      recorder.start();
      setRecordingMemoryId(memoryId);
    } catch {
      // Fallback: save a demo story prompt reply if mic unavailable
      setSavingStoryId(memoryId);
      const fd = new FormData();
      fd.append("memoryId", memoryId);
      fd.append("language", displayLang);
      const res = await fetch("/api/memory-story", { method: "POST", body: fd });
      const data = await res.json();
      if (res.ok && Array.isArray(data.memories)) {
        onMemoriesUpdated(data.memories, "Voice story saved onto Memory Wall!");
      }
      setSavingStoryId(null);
    }
  }

  function stopStoryRecording() {
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      recorderRef.current.stop();
    }
  }

  return (
    <div className="space-y-4 pb-6">
      <div className="flex items-end justify-between px-0.5">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#2F6B55]">
            Evergreen Archive
          </p>
          <h2 className="font-display text-2xl font-semibold text-[#231A14]">
            Memory Wall
          </h2>
        </div>
        <button
          type="button"
          onClick={() => setUploadOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-full bg-[#231A14] px-3.5 py-2 text-xs font-semibold text-[#FAF5EC] transition hover:bg-[#3A281E]"
        >
          <ImagePlus className="h-3.5 w-3.5" />
          Add Photo
        </button>
      </div>

      {/* Polaroid Memory Cards */}
      <div className="space-y-4">
        {memories.map((mem) => {
          const member = memberMap.get(mem.memberId);
          const promptText =
            dynamicPrompts[`${mem.id}:p:${displayLang}`] ||
            mem.interviewPrompt[displayLang] ||
            mem.interviewPrompt["en-IN"];
          const storyShown =
            dynamicStories[`${mem.id}:s:${displayLang}`] ||
            mem.storyTranslations?.[displayLang] ||
            mem.storyTranscript;
          const isRecording = recordingMemoryId === mem.id;
          const isSaving = savingStoryId === mem.id;

          return (
            <article
              key={mem.id}
              className="rounded-3xl border border-[#E8DCCA] bg-[#FFFBF4] p-3.5 shadow-sm"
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
                  <span className="absolute bottom-2 left-2 rounded-full bg-[#231A14]/75 px-2.5 py-0.5 text-[10px] font-semibold text-[#FAF5EC] backdrop-blur-sm">
                    {mem.yearLabel} · {mem.placeLabel}
                  </span>
                </div>
              ) : mem.illustrationKey ? (
                <MemoryIllustration variant={mem.illustrationKey} />
              ) : null}

              <div className="mt-3 space-y-2.5 px-1">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className={`font-display font-semibold text-[#231A14] ${seniorMode ? "text-xl" : "text-lg"}`}>
                      {mem.title}
                    </h3>
                    <p className="text-[11px] text-[#6E5B4B]">
                      {mem.yearLabel} · {mem.placeLabel} · with{" "}
                      {member?.name.split(" ")[0] || "Family"}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {mem.docAiStatus === "parsed" || mem.docAiStatus === "demo" ? (
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#D99429]/15 px-2 py-0.5 text-[10px] font-semibold text-[#8A5A10]">
                        <FileText className="h-3 w-3" />
                        Vision OCR
                      </span>
                    ) : (
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#E8DCCA]/70 px-2 py-0.5 text-[10px] font-medium text-[#6E5B4B]">
                        <Camera className="h-3 w-3" />
                        Photo
                      </span>
                    )}
                    {confirmMemId === mem.id ? (
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmMemId(null);
                          onDeleteMemory(mem.id);
                        }}
                        className="rounded-lg bg-[#C2522D] px-1.5 py-0.5 text-[9px] font-bold text-white"
                      >
                        Delete?
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmMemId(mem.id)}
                        aria-label="Delete memory"
                        className="rounded-lg p-1 text-[#A99582] hover:bg-[#C2522D]/10 hover:text-[#C2522D]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {/* OCR text read from card/letter */}
                {mem.extractedText && (
                  <div className="rounded-xl border border-dashed border-[#D9C4A4] bg-[#FBF4E6] px-3 py-2">
                    <p className="text-[9px] font-bold uppercase tracking-[0.14em] text-[#8A5A10]">
                      Read from print / handwriting
                    </p>
                    <p className="mt-1 whitespace-pre-line text-xs leading-relaxed text-[#3A281A]">
                      {mem.extractedText}
                    </p>
                  </div>
                )}

                {/* Interview Prompt */}
                <div className="rounded-xl bg-[#FAF5EC] p-3">
                  <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-[#C2522D]">
                    <Sparkles className="h-3 w-3" />
                    Ask {member?.name.split(" ")[0] || "them"}
                  </p>
                  <p className={`mt-1 leading-relaxed text-[#231A14] ${seniorMode ? "text-sm" : "text-xs"}`}>
                    &ldquo;{promptText}&rdquo;
                  </p>
                </div>

                {/* Pinned Voice Story */}
                {storyShown ? (
                  <div className="rounded-2xl border border-[#2F6B55]/25 bg-[#2F6B55]/[0.06] p-3">
                    <div className="mb-1 flex items-center justify-between">
                      <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#2F6B55]">
                        Voice Story ·{" "}
                        {mem.storyLanguage
                          ? LANGUAGES[mem.storyLanguage].nativeLabel
                          : "Saved"}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          speakStory(mem.id, storyShown, displayLang, member?.voiceGender || "female")
                        }
                        className="inline-flex items-center gap-1 rounded-full bg-[#2F6B55] px-2.5 py-1 text-[10px] font-semibold text-white"
                      >
                        {speakingId === mem.id ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Volume2 className="h-3 w-3" />
                        )}
                        Play
                      </button>
                    </div>
                    <p className={`leading-relaxed text-[#231A14] ${seniorMode ? "text-sm" : "text-xs"}`}>
                      {storyShown}
                    </p>
                    {mem.storyAudioUrl && (
                      <audio
                        src={mem.storyAudioUrl}
                        controls
                        className="mt-2 h-8 w-full"
                      />
                    )}
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() =>
                      isRecording ? stopStoryRecording() : startStoryRecording(mem.id)
                    }
                    disabled={isSaving}
                    className={`flex w-full items-center justify-center gap-2 rounded-2xl font-semibold text-white transition ${
                      isRecording
                        ? "bg-[#9F3E1E]"
                        : "bg-[#C2522D] hover:bg-[#9F3E1E]"
                    } ${seniorMode ? "py-3.5 text-base" : "py-2.5 text-xs"}`}
                  >
                    {isSaving ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Transcribing &amp; translating story...
                      </>
                    ) : isRecording ? (
                      <>
                        <Square className="h-4 w-4 fill-current" />
                        Stop &amp; Pin Story
                      </>
                    ) : (
                      <>
                        <Mic className="h-4 w-4" />
                        Record {member?.name.split(" ")[0] || "Family"}&apos;s Story
                      </>
                    )}
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </div>

      {/* Upload Photo / Letter Modal */}
      {uploadOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-[#231A14]/45 backdrop-blur-[2px] md:items-center md:p-4">
          <div className="w-full max-w-[430px] rounded-t-3xl border border-[#E8DCCA] bg-[#FAF5EC] p-5 shadow-2xl md:rounded-3xl">
            <div className="mb-4 flex items-start justify-between">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#2F6B55]">
                  Memory Wall
                </p>
                <h3 className="font-display text-2xl font-semibold text-[#231A14]">
                  Add Old Photo or Letter
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setUploadOpen(false)}
                className="rounded-full p-2 text-[#6E5B4B] hover:bg-[#E8DCCA]/60"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => photoInputRef.current?.click()}
              className="mb-3 flex h-28 w-full flex-col items-center justify-center overflow-hidden rounded-2xl border border-dashed border-[#CBB89D] bg-[#FFFBF4] text-[#6E5B4B] hover:border-[#2F6B55]"
            >
              {photoPreview ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={photoPreview} alt="Preview" className="h-full w-full object-cover" />
              ) : (
                <>
                  <ImagePlus className="mb-1 h-6 w-6 text-[#2F6B55]" />
                  <span className="text-xs font-semibold">Tap to pick photo or scanned letter</span>
                  <span className="text-[10px]">PNG or JPG · Back of photos &amp; invites work great</span>
                </>
              )}
            </button>
            <input
              ref={photoInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handlePhotoSelected}
            />

            <div className="space-y-2.5">
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Title (e.g., Nani's handwritten pickle recipe)"
                className="w-full rounded-xl border border-[#E8DCCA] bg-[#FFFBF4] px-3 py-2 text-sm focus:border-[#2F6B55] focus:outline-none"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  value={yearLabel}
                  onChange={(e) => setYearLabel(e.target.value)}
                  placeholder="Year (e.g. 1998)"
                  className="rounded-xl border border-[#E8DCCA] bg-[#FFFBF4] px-3 py-2 text-sm focus:border-[#2F6B55] focus:outline-none"
                />
                <input
                  value={placeLabel}
                  onChange={(e) => setPlaceLabel(e.target.value)}
                  placeholder="Place (e.g. Mysuru)"
                  className="rounded-xl border border-[#E8DCCA] bg-[#FFFBF4] px-3 py-2 text-sm focus:border-[#2F6B55] focus:outline-none"
                />
              </div>

              <select
                value={memberId}
                onChange={(e) => setMemberId(e.target.value)}
                className="w-full rounded-xl border border-[#E8DCCA] bg-[#FFFBF4] px-3 py-2 text-sm focus:border-[#2F6B55] focus:outline-none"
              >
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    Ask {m.name} ({LANGUAGES[m.preferredLang].nativeLabel})
                  </option>
                ))}
              </select>

              <label className="flex items-center gap-2 rounded-xl bg-[#FFFBF4] px-3 py-2 text-xs text-[#6E5B4B]">
                <input
                  type="checkbox"
                  checked={hasTextHint}
                  onChange={(e) => setHasTextHint(e.target.checked)}
                  className="accent-[#2F6B55]"
                />
                Contains printed or handwritten text (run Sarvam Vision OCR)
              </label>
            </div>

            {uploadError && (
              <p className="mt-2 rounded-xl bg-[#C2522D]/10 px-3 py-2 text-xs text-[#9F3E1E]">
                {uploadError}
              </p>
            )}

            <button
              type="button"
              onClick={handleCreateMemory}
              disabled={creatingMemory}
              className="mt-4 flex w-full items-center justify-center gap-2 rounded-2xl bg-[#2F6B55] py-3 text-sm font-semibold text-white transition hover:bg-[#245543] disabled:opacity-60"
            >
              {creatingMemory ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Scanning &amp; crafting question...
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" />
                  {appMode === "live"
                    ? "Save & Scan with Sarvam Vision"
                    : "Save to Memory Wall (Demo)"}
                </>
              )}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
