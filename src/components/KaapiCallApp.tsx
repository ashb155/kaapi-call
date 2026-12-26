"use client";

import React, { useEffect, useRef, useState } from "react";
import { Accessibility, Images, Loader2, MessageCircleHeart, PhoneCall, Radio, Users } from "lucide-react";
import { chooseEpisode } from "@/lib/choose-episode";
import { SEED_EPISODE } from "@/lib/seed";
import { isSupportedLang, LANGUAGE_LIST, LANGUAGES } from "@/lib/languages";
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
import { GroupChatTab, type UnsentRecording } from "./GroupChatTab";

type TabKey = "today" | "group" | "radio" | "memories";

export function KaapiCallApp() {
  const [tab, setTab] = useState<TabKey>("group");
  const [displayLang, setDisplayLang] = useState<SupportedLang>("en-IN");
  const [seniorMode, setSeniorMode] = useState(false);
  const [appMode, setAppMode] = useState<"live" | "demo">("demo");
  const [dropOpen, setDropOpen] = useState(false);
  const [familyOpen, setFamilyOpen] = useState(false);

  const [loading, setLoading] = useState(true); // until the family's real data has arrived once
  const [loadFailed, setLoadFailed] = useState(false);
  const [locked, setLocked] = useState(false); // the site password ran out
  const loadCount = useRef(0);
  const newestLoad = useRef(0);
  const [family, setFamily] = useState<FamilyProfile | null>(null);
  const [members, setMembers] = useState<FamilyMember[]>([]);
  const [notes, setNotes] = useState<VoiceNote[]>([]);
  const [nudges, setNudges] = useState<CallNudge[]>([]);
  const [reminders, setReminders] = useState<CallReminder[]>([]);
  const [episodes, setEpisodes] = useState<WeeklyEpisode[]>([SEED_EPISODE]);
  const [pickedEpisodeId, setPickedEpisodeId] = useState<string | null>(null);
  const episode = chooseEpisode(episodes, pickedEpisodeId);
  const preferredRadioLangRef = useRef<SupportedLang | null>(null);
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [stats, setStats] = useState<BackendStats | null>(null);
  // Kept here, not in the Group tab, so switching tabs doesn't lose a recording that failed to send
  const [unsent, setUnsent] = useState<UnsentRecording[]>([]);
  const [toast, setToast] = useState<string | null>(null);
  const [liveConnected, setLiveConnected] = useState(false);
  const [greeting, setGreeting] = useState("Welcome back");

  function computeGreeting(lang: SupportedLang): string {
    const h = new Date().getHours();
    const slot = h < 12 ? 0 : h < 17 ? 1 : h < 21 ? 2 : 3;
    const map: Record<SupportedLang, [string, string, string, string]> = {
      "en-IN": [
        "Good morning · Kaapi time",
        "Afternoon pause · Quick check-in?",
        "Evening chai · Prime call window",
        "Quiet night · 2-min catch-up",
      ],
      "hi-IN": [
        "सुप्रभात · कॉफ़ी का समय",
        "दोपहर की फुर्सत · एक छोटी कॉल?",
        "शाम की चाय · कॉल का सही वक्त",
        "शुभ रात्रि · सोने से पहले 2 मिनट",
      ],
      "kn-IN": [
        "ಶುಭೋದಯ · ಕಾಫಿ ಸಮಯ",
        "ಮಧ್ಯಾಹ್ನದ ವಿರಾಮ · ಒಂದು ಕಾಲ್?",
        "ಸಂಜೆ ವಾಕ್ ಸಮಯ · ಕಾಲ್ ಮಾಡಿ",
        "ಶುಭ ರಾತ್ರಿ · 2 ನಿಮಿಷ ಮಾತಾಡಿ",
      ],
      "ta-IN": [
        "காலை வணக்கம் · காபி நேரம்",
        "மதிய ஓய்வு · ஒரு சிறிய அழைப்பு?",
        "மாலை நேரம் · பேச நல்ல நேரம்",
        "இரவு வணக்கம் · 2 நிமிடம் பேசுங்கள்",
      ],
      "te-IN": [
        "శుభోదయం · కాఫీ సమయం",
        "మధ్యాహ్న విరామం · చిన్న కాల్?",
        "సాయంత్రం సమయం · మాట్లాడటానికి మంచి వేళ",
        "శుభ రాత్రి · 2 నిమిషాలు మాట్లాడండి",
      ],
      "ml-IN": [
        "സുപ്രഭാതം · കാപ്പി സമയം",
        "ഉച്ചയ്ക്ക് ചെറിയൊരു കോൾ?",
        "വൈകുന്നേരം · സംസാരിക്കാൻ നല്ല സമയം",
        "ശുഭരാത്രി · 2 മിനിറ്റ് സംസാരിക്കൂ",
      ],
      "bn-IN": [
        "সুপ্রভাত · চা-কফির সময়",
        "দুপুরের বিরতি · একটু ফোন করবেন?",
        "সন্ধ্যাবেলা · কথা বলার দারুণ সময়",
        "শুভ রাত্রি · ২ মিনিট কথা বলুন",
      ],
      "mr-IN": [
        "सुप्रभात · चहा-कॉफीची वेळ",
        "दुपारची विश्रांती · छोटासा फोन?",
        "संध्याकाळची वेळ · गप्पा मारूया",
        "शुभ रात्री · २ मिनिटे बोला",
      ],
      "gu-IN": [
        "સુપ્રભાત · ચા-કોફીનો સમય",
        "બપોરનો વિરામ · નાનો ફોન?",
        "સાંજનો સમય · વાત કરવાનો સારો સમય",
        "શુભ રાત્રિ · ૨ મિનિટ વાત કરો",
      ],
      "pa-IN": [
        "ਸਤ ਸ੍ਰੀ ਅਕਾਲ · ਚਾਹ ਦਾ ਵੇਲਾ",
        "ਦੁਪਹਿਰ ਦੀ ਫੁਰਸਤ · ਛੋਟੀ ਕਾਲ?",
        "ਸ਼ਾਮ ਦਾ ਵੇਲਾ · ਗੱਲ ਕਰਨ ਦਾ ਵਧੀਆ ਸਮਾਂ",
        "ਸ਼ੁਭ ਰਾਤ · 2 ਮਿੰਟ ਗੱਲ ਕਰੋ",
      ],
      "od-IN": [
        "ସୁପ୍ରଭାତ · ଚା-କଫି ସମୟ",
        "ଦ୍ୱିପ୍ରହର ବିରତି · ଛୋଟ କଲ୍?",
        "ସନ୍ଧ୍ୟା ସମୟ · କଥା ହେବାର ଭଲ ବେଳ",
        "ଶୁଭ ରାତ୍ରି · ୨ ମିନିଟ୍ କଥା ହୁଅନ୍ତୁ",
      ],
    };
    return map[lang]?.[slot] || map["en-IN"][slot];
  }

  useEffect(() => {
    setGreeting(computeGreeting(displayLang));
  }, [displayLang]);

  async function hydrateFromBackend() {
    const thisLoad = ++loadCount.current;
    try {
      const res = await fetch("/api/state", { cache: "no-store" });
      if (!res.ok) throw new Error(`State answered ${res.status}`);
      const d = await res.json();
      // An older answer that arrives late must not undo a newer one
      if (thisLoad < newestLoad.current) return;
      newestLoad.current = thisLoad;
      setLocked(false);
      setLoadFailed(false);
      setAppMode(d.mode === "live" ? "live" : "demo");
      if (d.family) setFamily(d.family);
      if (Array.isArray(d.members) && d.members.length) setMembers(d.members);
      if (Array.isArray(d.notes)) setNotes(d.notes);
      if (Array.isArray(d.nudges)) setNudges(d.nudges);
      if (Array.isArray(d.reminders)) setReminders(d.reminders);
      if (Array.isArray(d.episodes) && d.episodes.length) {
        setEpisodes(d.episodes);
        if (preferredRadioLangRef.current) {
          const want = preferredRadioLangRef.current;
          preferredRadioLangRef.current = null;
          const match = d.episodes.find((ep: WeeklyEpisode) => ep.language === want);
          if (match) setPickedEpisodeId(match.id);
        }
      }
      if (Array.isArray(d.memories)) setMemories(d.memories);
      if (d.stats) setStats(d.stats);
      setLoading(false);
    } catch {
      // What is on screen stays. Before the first load that is a message, never the sample family.
      setLoadFailed(true);
    }
  }

  // Any request on this page can find that the password ran out, so watch them all in one place.
  // This only shows a notice: leaving the page by itself could throw away an unsent recording.
  useEffect(() => {
    const original = window.fetch;
    window.fetch = async (...args) => {
      const res = await original(...args);
      if (res.status === 401) setLocked(true);
      return res;
    };
    return () => {
      window.fetch = original;
    };
  }, []);

  // The password is entered in another tab, so look again on coming back to this one
  useEffect(() => {
    if (!locked) return;
    const lookAgain = () => {
      if (document.visibilityState === "visible") hydrateFromBackend();
    };
    window.addEventListener("focus", hydrateFromBackend);
    document.addEventListener("visibilitychange", lookAgain);
    return () => {
      window.removeEventListener("focus", hydrateFromBackend);
      document.removeEventListener("visibilitychange", lookAgain);
    };
  }, [locked]);

  // Live updates can stop for good when the server restarts, so ask too while a note is being read
  const listening = notes.some((n) => n.status === "processing");
  useEffect(() => {
    if (!listening) return;
    const timer = window.setInterval(hydrateFromBackend, 5000);
    return () => window.clearInterval(timer);
  }, [listening]);

  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
    // Support Share-with-Ajji deep link: /?tab=radio&lang=kn-IN&senior=1
    const params = new URLSearchParams(window.location.search);
    const t = params.get("tab");
    const l = params.get("lang");
    const s = params.get("senior");
    if (t === "radar") setTab("today");
    else if (t === "today" || t === "group" || t === "radio" || t === "memories") setTab(t);
    if (isSupportedLang(l)) {
      setDisplayLang(l);
      if (t === "radio") preferredRadioLangRef.current = l;
    }
    if (s === "1" || s === "true") setSeniorMode(true);

    hydrateFromBackend();

    // Real-time Server-Sent Events sync across tabs / phones
    let es: EventSource;
    let reopen: number | undefined;
    const connect = () => {
      es = new EventSource("/api/events");
      es.onopen = () => {
        setLiveConnected(true);
        hydrateFromBackend(); // catch up on anything missed while the phone was asleep
      };
      es.onerror = () => {
        setLiveConnected(false);
        // The browser retries a dropped connection itself, but gives up after an error answer
        // such as a 401 or a 502. Only then is this one closed, so two are never open.
        if (es.readyState === EventSource.CLOSED) reopen = window.setTimeout(connect, 5000);
      };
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
    };
    connect();
    return () => {
      window.clearTimeout(reopen);
      es.close();
    };
  }, []);

  function showToast(msg: string) {
    setToast(msg);
    window.setTimeout(() => setToast(null), 2800);
  }

  function keepUnsent(recording: UnsentRecording) {
    setUnsent((list) => (list.includes(recording) ? list : [...list, recording]));
    showToast("Not sent. The recording is kept in Group.");
  }

  function handleVoiceNoteCreated(updatedNotes: VoiceNote[], updatedNudges: CallNudge[]) {
    setNotes(updatedNotes);
    setNudges(updatedNudges);
    setTab("today");
    hydrateFromBackend();
    showToast("Saved. Listening to it now.");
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

  async function handleRetryNote(noteId: string) {
    try {
      const res = await fetch(`/api/voice-note/${noteId}/retry`, { method: "POST" });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error);
      if (Array.isArray(d.notes)) setNotes(d.notes);
      hydrateFromBackend();
    } catch {
      showToast("Could not try again. Please check your connection.");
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
      {/* Desktop Editorial Sidebar */}
      <aside className="hidden w-[340px] shrink-0 flex-col space-y-6 py-4 lg:flex">
        {/* Eyebrow + Brand Lockup */}
        <div>
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-[11px] font-medium tracking-wide text-[#9F3E1E]">
            Call Family More · 2026
          </span>

          <div className="mt-3 flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#C2522D] text-[#FFF8EE]">
              <Radio className="h-5 w-5" />
            </div>
            <div>
              <h1 className="font-display text-4xl font-semibold leading-none tracking-tight text-[#231A14]">
                Kaapi &amp; Call
              </h1>
              <p className="mt-1 text-xs font-medium text-[#2F6B55]">
                {family?.name || "Our Family Circle"} · {members.length} members ·{" "}
                <span className="text-[#6E5B4B]">{family?.code || "KAAPI-2026"}</span>
              </p>
            </div>
          </div>

          <p className="mt-4 text-[14px] leading-[1.6] text-[#5B493B]">
            One warm circle across{" "}
            <strong className="font-semibold text-[#231A14]">10 Indian languages &amp; English</strong>.
            Drop quick voice notes all week — get gentle daily call reminders, an
            auto-translated family chat, a cozy{" "}
            <strong className="font-semibold text-[#231A14]">Sunday Radio</strong> show, and
            preserved photo stories.
          </p>
        </div>

        {/* This Week's Circle Card */}
        <div className="rounded-2xl border border-[#E2D5C0] bg-[#FAF6EE] p-5">
          <div className="mb-3.5 flex items-center justify-between border-b border-[#E8DCCA] pb-2.5">
            <p className="text-[11px] font-medium text-[#6E5B4B]">
              This week in your circle
            </p>
            {liveConnected && (
              <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#2F6B55]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#2F6B55]" />
                Live
              </span>
            )}
          </div>

          {stats ? (
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setTab("today")}
                className="rounded-2xl border border-[#EFE6D8] bg-[#FAF5EC] p-3 text-left transition hover:border-[#2F6B55]/40"
              >
                <p className="font-display text-2xl font-semibold tabular-nums leading-none text-[#2F6B55]">
                  {stats.membersReachedThisWeek}/{stats.totalMembers}
                </p>
                <p className="mt-1.5 text-[11px] font-medium text-[#6E5B4B]">Reached this week</p>
              </button>
              <button
                type="button"
                onClick={() => setTab("today")}
                className="rounded-2xl border border-[#EFE6D8] bg-[#FAF5EC] p-3 text-left transition hover:border-[#D99429]/50"
              >
                <p className="font-display text-2xl font-semibold tabular-nums leading-none text-[#C48216]">
                  {stats.pendingRemindersToday}
                </p>
                <p className="mt-1.5 text-[11px] font-medium text-[#6E5B4B]">Due today</p>
              </button>
              <button
                type="button"
                onClick={() => setTab("group")}
                className="rounded-2xl border border-[#EFE6D8] bg-[#FAF5EC] p-3 text-left transition hover:border-[#C2522D]/40"
              >
                <p className="font-display text-2xl font-semibold tabular-nums leading-none text-[#C2522D]">
                  {stats.totalNotes}
                </p>
                <p className="mt-1.5 text-[11px] font-medium text-[#6E5B4B]">Voice notes</p>
              </button>
              <button
                type="button"
                onClick={() => setTab("radio")}
                className="rounded-2xl border border-[#EFE6D8] bg-[#FAF5EC] p-3 text-left transition hover:border-[#231A14]/30"
              >
                <p className="font-display text-2xl font-semibold tabular-nums leading-none text-[#231A14]">
                  {stats.episodesCount}
                </p>
                <p className="mt-1.5 text-[11px] font-medium text-[#6E5B4B]">Sunday shows</p>
              </button>
            </div>
          ) : (
            <p className="text-xs text-[#8E7A68]">Loading circle activity...</p>
          )}

          {/* Quick Explore Actions */}
          <div className="mt-3.5 flex flex-wrap gap-2 border-t border-[#EFE6D8] pt-3.5">
            <button
              type="button"
              onClick={() => {
                setTab("radio");
                setDisplayLang("kn-IN");
                setSeniorMode(true);
                const knEp = episodes.find((ep) => ep.language === "kn-IN");
                if (knEp) setPickedEpisodeId(knEp.id);
                showToast("Previewing Ajji's Kannada Senior view");
              }}
              className="rounded-full bg-[#231A14] px-3 py-1.5 text-[11px] font-semibold text-[#FAF5EC] transition hover:bg-[#3A281E]"
            >
              Try Ajji View · ಕನ್ನಡ
            </button>
            <button
              type="button"
              onClick={() => setFamilyOpen(true)}
              className="rounded-full border border-[#DFC9A6] bg-[#FAF5EC] px-3 py-1.5 text-[11px] font-semibold text-[#231A14] transition hover:border-[#2F6B55]"
            >
              Manage Circle
            </button>
          </div>
        </div>

        {/* Crisp Powered-By Strip */}
        <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-medium text-[#7D6A59]">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-semibold ${
              appMode === "live"
                ? "bg-[#2F6B55]/10 text-[#2F6B55]"
                : "bg-[#D99429]/15 text-[#8A5A10]"
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                appMode === "live" ? "bg-[#2F6B55]" : "bg-[#D99429]"
              }`}
            />
            {appMode === "live" ? "Sarvam AI Live" : "Demo Mode"}
          </span>
          <span className="rounded-full border border-[#E4D5BF] bg-[#FFFBF4]/70 px-2 py-0.5">
            Saaras v4
          </span>
          <span className="rounded-full border border-[#E4D5BF] bg-[#FFFBF4]/70 px-2 py-0.5">
            105B
          </span>
          <span className="rounded-full border border-[#E4D5BF] bg-[#FFFBF4]/70 px-2 py-0.5">
            Mayura
          </span>
          <span className="rounded-full border border-[#E4D5BF] bg-[#FFFBF4]/70 px-2 py-0.5">
            Bulbul v4
          </span>
          <span className="rounded-full border border-[#E4D5BF] bg-[#FFFBF4]/70 px-2 py-0.5">
            Vision
          </span>
        </div>
      </aside>

      {/* Mobile-First PWA Shell */}
      <main
        className={`relative flex min-h-[100dvh] w-full flex-col bg-[#FAF6EE] md:h-[min(860px,92dvh)] md:min-h-0 md:w-[430px] md:overflow-hidden md:rounded-[28px] md:border md:border-[#DFD1BA] md:shadow-[0_18px_48px_rgba(35,26,20,0.09)] ${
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
              <select
                value={displayLang}
                onChange={(e) => setDisplayLang(e.target.value as SupportedLang)}
                aria-label="Choose display language (10 Indian languages + English)"
                className="h-8 rounded-full border border-[#E8DCCA] bg-[#FFFBF4] px-2.5 text-[11px] font-bold text-[#231A14] focus:border-[#C2522D] focus:outline-none"
              >
                {LANGUAGE_LIST.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.nativeLabel}
                  </option>
                ))}
              </select>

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
              <span className="inline-flex items-center gap-1.5 text-[10px] font-medium text-[#2F6B55]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#2F6B55]" />
                Synced
              </span>
            )}
          </div>
          {loading && loadFailed ? (
            <div className="flex h-48 flex-col items-center justify-center gap-3 text-sm text-[#6E5B4B]">
              <p>We couldn&apos;t load your family.</p>
              <button
                type="button"
                onClick={hydrateFromBackend}
                className="rounded-xl bg-[#C2522D] px-4 py-2 font-semibold text-white"
              >
                Try again
              </button>
            </div>
          ) : loading ? (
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
                  onRetryNote={handleRetryNote}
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
                  onError={(msg) => showToast(msg)}
                />
              )}

              {tab === "group" && (
                <GroupChatTab
                  members={members}
                  notes={notes}
                  displayLang={displayLang}
                  seniorMode={seniorMode}
                  unsent={unsent}
                  onNotSent={keepUnsent}
                  onSentAgain={(recording) => setUnsent((list) => list.filter((r) => r !== recording))}
                  onMessageCreated={(updatedNotes, updatedNudges, msg) => {
                    setNotes(updatedNotes);
                    if (updatedNudges.length) setNudges(updatedNudges);
                    hydrateFromBackend();
                    showToast(msg);
                  }}
                  onDeleteNote={handleDeleteNote}
                  onRetryNote={handleRetryNote}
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
                  onSelectEpisode={(ep) => setPickedEpisodeId(ep.id)}
                  onEpisodeGenerated={(ep, archive) => {
                    setPickedEpisodeId(ep.id);
                    setEpisodes(archive);
                    hydrateFromBackend();
                    showToast("Fresh Sunday edition saved to archive!");
                  }}
                  onNotSent={keepUnsent}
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
                  onError={(msg) => showToast(msg)}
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

        {/* Bottom Mobile Navigation (Group first!) */}
        <nav className="sticky bottom-0 z-20 grid grid-cols-4 border-t border-[#E8DCCA] bg-[#FFFBF4]/95 px-1.5 pb-2 pt-2 backdrop-blur-md">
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
            onClick={() => setTab("today")}
            className={`relative flex flex-col items-center gap-1 rounded-2xl py-1.5 transition ${
              tab === "today" ? "text-[#C2522D]" : "text-[#8E7A68]"
            }`}
          >
            <PhoneCall className="h-5 w-5" />
            <span className="text-[10px] font-bold">Radar</span>
            {(() => {
              const endOfToday = new Date();
              endOfToday.setHours(23, 59, 59, 999);
              const dueCount = reminders.filter(
                (r) => r.status === "pending" && new Date(r.dueAt).getTime() <= endOfToday.getTime()
              ).length;
              if (dueCount <= 0) return null;
              return (
                <span
                  title={`${dueCount} reminder${dueCount === 1 ? "" : "s"} due today`}
                  className="absolute right-3 top-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[#C2522D] px-1 text-[9px] font-bold text-white"
                >
                  {dueCount}
                </span>
              );
            })()}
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

      {/* Opens a new tab on purpose, so an unsent recording on this page survives. Above the sheets. */}
      {locked && (
        <div
          role="alert"
          className="fixed inset-x-4 top-4 z-[60] mx-auto flex max-w-[400px] items-center justify-between gap-3 rounded-2xl bg-[#231A14] px-4 py-3 text-sm text-[#FAF5EC] shadow-lg"
        >
          <span>
            Enter the site password again.
            {unsent.length > 0 && " Your recording is kept here. Come back to this tab to send it."}
          </span>
          <a
            href={`/unlock?next=${encodeURIComponent(window.location.pathname + window.location.search)}`}
            target="_blank"
            rel="noopener"
            className="shrink-0 rounded-xl bg-[#C2522D] px-3 py-2 font-semibold text-white"
          >
            Open
          </a>
        </div>
      )}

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
