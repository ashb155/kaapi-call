"use client";

import React, { useEffect, useState } from "react";
import { Accessibility, Database, Images, Loader2, MessageCircleHeart, PhoneCall, Radio, Users } from "lucide-react";
import {
  SEED_EPISODE,
  SEED_FAMILY,
  SEED_MEMORIES,
  SEED_NOTES,
  SEED_NUDGES,
} from "@/lib/seed";
import { LANGUAGE_LIST } from "@/lib/languages";
import type {
  BackendStats,
  CallNudge,
  CallReminder,
  FamilyMember,
  FamilyProfile,
  MemoryItem,
  SupportedLang,
  VoiceNote,
  WeeklyEpisode,
} from "@/lib/types";
import { TodayTab } from "./TodayTab";
import { RadioTab } from "./RadioTab";
import { MemoriesTab } from "./MemoriesTab";
import { VoiceDropSheet } from "./VoiceDropSheet";
import { FamilySheet } from "./FamilySheet";
import { GroupChatTab } from "./GroupChatTab";

type TabKey = "today" | "group" | "radio" | "memories";

export function KaapiCallApp() {
  const [tab, setTab] = useState<TabKey>("today");
  const [displayLang, setDisplayLang] = useState<SupportedLang>("en-IN");
  const [seniorMode, setSeniorMode] = useState(false);
  const [appMode, setAppMode] = useState<"live" | "demo">("demo");
  const [dropOpen, setDropOpen] = useState(false);
  const [familyOpen, setFamilyOpen] = useState(false);

  const [loading, setLoading] = useState(true);
  const [family, setFamily] = useState<FamilyProfile | null>(null);
  const [members, setMembers] = useState<FamilyMember[]>(SEED_FAMILY);
  const [notes, setNotes] = useState<VoiceNote[]>(SEED_NOTES);
  const [nudges, setNudges] = useState<CallNudge[]>(SEED_NUDGES);
  const [reminders, setReminders] = useState<CallReminder[]>([]);
  const [episode, setEpisode] = useState<WeeklyEpisode>(SEED_EPISODE);
  const [episodes, setEpisodes] = useState<WeeklyEpisode[]>([SEED_EPISODE]);
  const [memories, setMemories] = useState<MemoryItem[]>(SEED_MEMORIES);
  const [stats, setStats] = useState<BackendStats | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [liveConnected, setLiveConnected] = useState(false);
  const [greeting, setGreeting] = useState("Welcome back");

  function computeGreeting(lang: SupportedLang): string {
    const h = new Date().getHours();
    if (h < 12) {
      return lang === "hi-IN"
        ? "सुप्रभात · कॉफ़ी का समय"
        : lang === "kn-IN"
          ? "ಶುಭೋದಯ · ಕಾಫಿ ಸಮಯ"
          : "Good morning · Kaapi time";
    }
    if (h < 17) {
      return lang === "hi-IN"
        ? "दोपहर की फुर्सत · एक छोटी कॉल?"
        : lang === "kn-IN"
          ? "ಮಧ್ಯಾಹ್ನದ ವಿರಾಮ · ಒಂದು ಕಾಲ್?"
          : "Afternoon pause · Quick check-in?";
    }
    if (h < 21) {
      return lang === "hi-IN"
        ? "शाम की चाय · कॉल का सही वक्त"
        : lang === "kn-IN"
          ? "ಸಂಜೆ ವಾಕ್ ಸಮಯ · ಕಾಲ್ ಮಾಡಿ"
          : "Evening chai · Prime call window";
    }
    return lang === "hi-IN"
      ? "शुभ रात्रि · सोने से पहले 2 मिनट"
      : lang === "kn-IN"
        ? "ಶುಭ ರಾತ್ರಿ · 2 ನಿಮಿಷ ಮಾತಾಡಿ"
        : "Quiet night · 2-min catch-up";
  }

  useEffect(() => {
    setGreeting(computeGreeting(displayLang));
  }, [displayLang]);

  async function hydrateFromBackend() {
    try {
      const res = await fetch("/api/state", { cache: "no-store" });
      if (!res.ok) return;
      const d = await res.json();
      setAppMode(d.mode === "live" ? "live" : "demo");
      if (d.family) setFamily(d.family);
      if (Array.isArray(d.members) && d.members.length) setMembers(d.members);
      if (Array.isArray(d.notes)) setNotes(d.notes);
      if (Array.isArray(d.nudges)) setNudges(d.nudges);
      if (Array.isArray(d.reminders)) setReminders(d.reminders);
      if (d.episode?.segments?.length) setEpisode(d.episode);
      if (Array.isArray(d.episodes) && d.episodes.length) setEpisodes(d.episodes);
      if (Array.isArray(d.memories)) setMemories(d.memories);
      if (d.stats) setStats(d.stats);
    } catch {
      // Keep seeded fallback visible if offline
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
    // Support Share-with-Ajji deep link: /?tab=radio&lang=kn-IN&senior=1
    const params = new URLSearchParams(window.location.search);
    const t = params.get("tab");
    const l = params.get("lang");
    const s = params.get("senior");
    if (t === "today" || t === "group" || t === "radio" || t === "memories") setTab(t);
    if (l === "en-IN" || l === "hi-IN" || l === "kn-IN") setDisplayLang(l);
    if (s === "1" || s === "true") setSeniorMode(true);

    hydrateFromBackend();

    // Real-time Server-Sent Events sync across tabs / phones
    const es = new EventSource("/api/events");
    es.onopen = () => setLiveConnected(true);
    es.onerror = () => setLiveConnected(false);
    es.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data) as { topic?: string };
        if (msg.topic && msg.topic !== "connected") {
          hydrateFromBackend();
        }
      } catch {
        // ignore keepalives
      }
    };
    return () => {
      es.close();
    };
  }, []);

  function showToast(msg: string) {
    setToast(msg);
    window.setTimeout(() => setToast(null), 2800);
  }

  function handleVoiceNoteCreated(updatedNotes: VoiceNote[], updatedNudges: CallNudge[]) {
    setNotes(updatedNotes);
    setNudges(updatedNudges);
    setTab("today");
    hydrateFromBackend();
    showToast("Saved & Call Radar updated live!");
  }

  async function handleToggleCalled(memberId: string, nudgeId: string, called: boolean) {
    try {
      const res = await fetch("/api/calls", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ memberId, nudgeId, called }),
      });
      if (!res.ok) return;
      const d = await res.json();
      if (Array.isArray(d.members)) setMembers(d.members);
      if (Array.isArray(d.nudges)) setNudges(d.nudges);
      if (d.stats) setStats(d.stats);
      showToast(called ? "Call logged & streak updated!" : "Unmarked call");
    } catch {
      showToast("Could not update call log");
    }
  }

  async function handleDeleteNote(noteId: string) {
    try {
      const res = await fetch(`/api/voice-note/${noteId}`, { method: "DELETE" });
      if (!res.ok) return;
      const d = await res.json();
      if (Array.isArray(d.notes)) setNotes(d.notes);
      if (Array.isArray(d.nudges)) setNudges(d.nudges);
      if (d.stats) setStats(d.stats);
      showToast("Voice note removed");
    } catch {
      showToast("Could not delete voice note");
    }
  }

  async function handleDeleteMemory(memoryId: string) {
    try {
      const res = await fetch(`/api/memory/${memoryId}`, { method: "DELETE" });
      if (!res.ok) return;
      const d = await res.json();
      if (Array.isArray(d.memories)) setMemories(d.memories);
      if (d.stats) setStats(d.stats);
      showToast("Memory removed");
    } catch {
      showToast("Could not delete memory");
    }
  }

  return (
    <div className="min-h-[100dvh] md:flex md:items-center md:justify-center md:gap-10 md:px-6 md:py-6">
      {/* Desktop Studio Sidebar */}
      <aside className="hidden max-w-xs flex-col space-y-5 lg:flex">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#DFC9A6] bg-[#FFFBF4] px-3 py-1 text-[11px] font-bold uppercase tracking-[0.16em] text-[#C2522D]">
            Sarvam Year-End Hackathon · Call Family More
          </span>
          <h1 className="mt-3 font-display text-5xl font-semibold leading-[1.05] text-[#231A14]">
            Kaapi &amp; Call
          </h1>
          <p className="mt-2 text-xs font-semibold text-[#2F6B55]">
            {family?.name || "Our Family Circle"} · {members.length} members
          </p>
          <p className="mt-2 text-sm leading-relaxed text-[#6E5B4B]">
            Real SQLite backend + saved media storage. Drop messy voice notes in{" "}
            <strong className="text-[#231A14]">Hindi, Kannada or Hinglish</strong> — get{" "}
            <strong className="text-[#231A14]">live Call Radar nudges</strong>, a cozy{" "}
            <strong className="text-[#231A14]">weekly Sunday radio show</strong> with cached Bulbul WAVs, and preserved{" "}
            <strong className="text-[#231A14]">photo voice stories</strong>.
          </p>
        </div>

        <div className="space-y-2.5 rounded-3xl border border-[#E8DCCA] bg-[#FFFBF4]/85 p-4 text-xs">
          <div className="flex items-center justify-between">
            <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.16em] text-[#2F6B55]">
              <Database className="h-3.5 w-3.5" />
              Persistent Backend
            </p>
            {family && (
              <span className="rounded bg-[#E8DCCA]/70 px-1.5 py-0.5 text-[10px] font-bold text-[#231A14]">
                {family.code}
              </span>
            )}
          </div>
          {stats ? (
            <div className="grid grid-cols-2 gap-2 pt-1">
              <div className="rounded-xl bg-[#FAF5EC] p-2.5">
                <p className="font-display text-lg font-bold text-[#2F6B55]">
                  {stats.membersReachedThisWeek}/{stats.totalMembers}
                </p>
                <p className="text-[10px] text-[#6E5B4B]">Reached this week</p>
              </div>
              <div className="rounded-xl bg-[#FAF5EC] p-2.5">
                <p className="font-display text-lg font-bold text-[#D99429]">
                  {stats.pendingRemindersToday}
                </p>
                <p className="text-[10px] text-[#6E5B4B]">Reminders due today</p>
              </div>
              <div className="rounded-xl bg-[#FAF5EC] p-2.5">
                <p className="font-display text-lg font-bold text-[#C2522D]">{stats.episodesCount}</p>
                <p className="text-[10px] text-[#6E5B4B]">Sunday editions</p>
              </div>
              <div className="rounded-xl bg-[#FAF5EC] p-2.5">
                <p className="font-display text-lg font-bold text-[#8A5A10]">{stats.cachedTtsClips}</p>
                <p className="text-[10px] text-[#6E5B4B]">Cached TTS WAVs</p>
              </div>
            </div>
          ) : (
            <p className="text-[11px] text-[#8E7A68]">Syncing with SQLite database...</p>
          )}
        </div>

        <p className="text-[11px] leading-relaxed text-[#8E7A68]">
          {appMode === "live" ? (
            <span className="font-semibold text-[#2F6B55]">
              ● Live Sarvam API connected via SARVAM_API_KEY
            </span>
          ) : (
            <span>
              Running in <strong>Demo Mode</strong>. Add{" "}
              <code className="rounded bg-[#E8DCCA]/70 px-1 py-0.5 text-[#231A14]">
                SARVAM_API_KEY
              </code>{" "}
              in <code className="rounded bg-[#E8DCCA]/70 px-1 py-0.5">.env.local</code>{" "}
              for live Saaras v4, Sarvam 105B, Bulbul &amp; Vision OCR.
            </span>
          )}
        </p>
      </aside>

      {/* Mobile-First PWA Shell */}
      <main
        className={`relative flex min-h-[100dvh] w-full flex-col bg-[#FAF5EC] md:h-[min(860px,92dvh)] md:min-h-0 md:w-[430px] md:overflow-hidden md:rounded-[38px] md:border md:border-[#DFC9A6] md:shadow-2xl md:shadow-[#231A14]/15 ${
          seniorMode ? "senior-mode" : ""
        }`}
      >
        {/* Top Bar */}
        <header className="sticky top-0 z-20 border-b border-[#E8DCCA] bg-[#FAF5EC]/92 px-4 pb-3 pt-4 backdrop-blur-md">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#C2522D] text-white shadow-sm">
                <Radio className="h-4.5 w-4.5" />
              </div>
              <div>
                <h1 className="font-display text-lg font-bold leading-none text-[#231A14]">
                  Kaapi &amp; Call
                </h1>
                <span
                  className={`mt-0.5 inline-flex items-center gap-1 text-[10px] font-semibold ${
                    appMode === "live" ? "text-[#2F6B55]" : "text-[#8A5A10]"
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      appMode === "live" ? "bg-[#2F6B55]" : "bg-[#D99429]"
                    }`}
                  />
                  {appMode === "live" ? "Sarvam Live" : "Demo · SQLite"}
                  {liveConnected ? " · Sync" : ""}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <div className="flex rounded-full border border-[#E8DCCA] bg-[#FFFBF4] p-0.5">
                {LANGUAGE_LIST.map((l) => (
                  <button
                    key={l.code}
                    type="button"
                    onClick={() => setDisplayLang(l.code)}
                    className={`rounded-full px-2 py-1 text-[10px] font-bold transition ${
                      displayLang === l.code
                        ? "bg-[#231A14] text-[#FAF5EC]"
                        : "text-[#6E5B4B] hover:text-[#231A14]"
                    }`}
                  >
                    {l.shortLabel}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => setFamilyOpen(true)}
                title="Manage family circle"
                aria-label="Manage family circle"
                className="flex h-8 w-8 items-center justify-center rounded-full border border-[#E8DCCA] bg-[#FFFBF4] text-[#6E5B4B] hover:border-[#2F6B55] hover:text-[#2F6B55]"
              >
                <Users className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={() => setSeniorMode((s) => !s)}
                title="Toggle larger elder-friendly Senior Mode"
                aria-label="Toggle Senior Mode"
                className={`flex h-8 w-8 items-center justify-center rounded-full border transition ${
                  seniorMode
                    ? "border-[#2F6B55] bg-[#2F6B55] text-white"
                    : "border-[#E8DCCA] bg-[#FFFBF4] text-[#6E5B4B]"
                }`}
              >
                <Accessibility className="h-4 w-4" />
              </button>
            </div>
          </div>
        </header>

        {/* Scrollable Content */}
        <div
          className={`no-scrollbar flex-1 px-4 pt-3 ${
            tab === "group" ? "flex flex-col overflow-hidden" : "overflow-y-auto"
          }`}
        >
          <div className="mb-3 flex shrink-0 items-center justify-between px-0.5 text-[11px] font-medium text-[#6E5B4B]">
            <span>{greeting}</span>
            {liveConnected && (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#2F6B55]/10 px-2 py-0.5 text-[9px] font-bold uppercase tracking-[0.12em] text-[#2F6B55]">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#2F6B55]" />
                Real-time
              </span>
            )}
          </div>
          {loading ? (
            <div className="flex h-48 flex-col items-center justify-center gap-2 text-xs text-[#6E5B4B]">
              <Loader2 className="h-5 w-5 animate-spin text-[#C2522D]" />
              Loading family circle...
            </div>
          ) : (
            <>
              {tab === "today" && (
                <TodayTab
                  members={members}
                  nudges={nudges}
                  notes={notes}
                  reminders={reminders}
                  stats={stats}
                  displayLang={displayLang}
                  seniorMode={seniorMode}
                  onOpenDrop={() => setDropOpen(true)}
                  onJumpToRadio={() => setTab("radio")}
                  onToggleCalled={handleToggleCalled}
                  onDeleteNote={handleDeleteNote}
                  onRemindersChanged={(updated, msg) => {
                    setReminders(updated);
                    hydrateFromBackend();
                    showToast(msg);
                  }}
                  onRecapSaved={(payload) => {
                    setMembers(payload.members);
                    setNudges(payload.nudges);
                    setReminders(payload.reminders);
                    setStats(payload.stats);
                    showToast(payload.msg);
                  }}
                />
              )}

              {tab === "group" && (
                <GroupChatTab
                  members={members}
                  notes={notes}
                  displayLang={displayLang}
                  seniorMode={seniorMode}
                  onMessageCreated={(updatedNotes, updatedNudges, msg) => {
                    setNotes(updatedNotes);
                    if (updatedNudges.length) setNudges(updatedNudges);
                    hydrateFromBackend();
                    showToast(msg);
                  }}
                  onDeleteNote={handleDeleteNote}
                  onJumpToRadio={() => setTab("radio")}
                />
              )}

              {tab === "radio" && (
                <RadioTab
                  episode={episode}
                  episodes={episodes}
                  members={members}
                  notes={notes}
                  displayLang={displayLang}
                  seniorMode={seniorMode}
                  appMode={appMode}
                  onChangeLang={setDisplayLang}
                  onSelectEpisode={(ep) => setEpisode(ep)}
                  onEpisodeGenerated={(ep, archive) => {
                    setEpisode(ep);
                    setEpisodes(archive);
                    hydrateFromBackend();
                    showToast("Fresh Sunday edition saved to archive!");
                  }}
                  onQuickReplySaved={(msg) => {
                    hydrateFromBackend();
                    showToast(msg);
                  }}
                />
              )}

              {tab === "memories" && (
                <MemoriesTab
                  memories={memories}
                  members={members}
                  displayLang={displayLang}
                  seniorMode={seniorMode}
                  appMode={appMode}
                  onMemoriesUpdated={(updated, msg) => {
                    setMemories(updated);
                    hydrateFromBackend();
                    showToast(msg);
                  }}
                  onDeleteMemory={handleDeleteMemory}
                />
              )}
            </>
          )}
        </div>

        {/* Toast */}
        {toast && (
          <div className="pointer-events-none absolute bottom-20 left-4 right-4 z-40 rounded-2xl bg-[#231A14] px-4 py-2.5 text-center text-xs font-medium text-[#FAF5EC] shadow-lg">
            {toast}
          </div>
        )}

        {/* Bottom Mobile Navigation (4 cohesive tabs) */}
        <nav className="sticky bottom-0 z-20 grid grid-cols-4 border-t border-[#E8DCCA] bg-[#FFFBF4]/95 px-1.5 pb-2 pt-2 backdrop-blur-md">
          <button
            type="button"
            onClick={() => setTab("today")}
            className={`flex flex-col items-center gap-1 rounded-2xl py-1.5 transition ${
              tab === "today" ? "text-[#C2522D]" : "text-[#8E7A68]"
            }`}
          >
            <PhoneCall className="h-5 w-5" />
            <span className="text-[10px] font-bold">Radar</span>
          </button>

          <button
            type="button"
            onClick={() => setTab("group")}
            className={`relative flex flex-col items-center gap-1 rounded-2xl py-1.5 transition ${
              tab === "group" ? "text-[#C2522D]" : "text-[#8E7A68]"
            }`}
          >
            <MessageCircleHeart className="h-5 w-5" />
            <span className="text-[10px] font-bold">Group</span>
            {notes.length > 0 && (
              <span className="absolute right-3 top-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[#2F6B55] px-1 text-[9px] font-bold text-white">
                {notes.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setTab("radio")}
            className={`flex flex-col items-center gap-1 rounded-2xl py-1.5 transition ${
              tab === "radio" ? "text-[#C2522D]" : "text-[#8E7A68]"
            }`}
          >
            <Radio className="h-5 w-5" />
            <span className="text-[10px] font-bold">Radio</span>
          </button>

          <button
            type="button"
            onClick={() => setTab("memories")}
            className={`flex flex-col items-center gap-1 rounded-2xl py-1.5 transition ${
              tab === "memories" ? "text-[#C2522D]" : "text-[#8E7A68]"
            }`}
          >
            <Images className="h-5 w-5" />
            <span className="text-[10px] font-bold">Memories</span>
          </button>
        </nav>
      </main>

      {/* Modals / Sheets */}
      <VoiceDropSheet
        open={dropOpen}
        onClose={() => setDropOpen(false)}
        members={members}
        appMode={appMode}
        onCreated={handleVoiceNoteCreated}
      />
      <FamilySheet
        open={familyOpen}
        onClose={() => setFamilyOpen(false)}
        family={family}
        members={members}
        onFamilyRenamed={(f) => {
          setFamily(f);
          showToast(`Renamed circle to "${f.name}"`);
        }}
        onMembersChanged={(updated, msg) => {
          setMembers(updated);
          hydrateFromBackend();
          showToast(msg);
        }}
      />
    </div>
  );
}
