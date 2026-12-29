"use client";

import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Accessibility, Images, Loader2, MessageCircleHeart, PhoneCall, Radio, Users } from "lucide-react";
import { stopSound } from "@/lib/audio";
import { chooseEpisode } from "@/lib/choose-episode";
import { fetchAs, onlyWhile, whyFailed } from "@/lib/drafts";
import { appendVisitorNotesToShow, familyShow } from "@/lib/family-show";
import { canUse } from "@/lib/features";
import { isSupportedLang, LANGUAGE_LIST, LANGUAGES } from "@/lib/languages";
import { hasNotes, restoreNotes, settleNotes, waitingNotes } from "@/lib/note-box";
import { load, markSample, useUnsent, wouldLose } from "@/lib/phone-store";
import { flushWords, hasRecording, restoreRecaps, savedWith, settleRecaps } from "@/lib/recap-box";
import type { RadarCard } from "@/lib/radar";
import { forgetSamples } from "@/lib/sample-leftovers";
import { hasStories, restoreStories, settleStories, waitingStories } from "@/lib/story-box";
import { say as sayNow } from "@/lib/say";
import type { Session } from "@/lib/session";
import type {
  BackendStats,
  CallLogEntry,
  CallReminder,
  FamilyMember,
  FamilyProfile,
  MemoryItem,
  SupportedLang,
  VoiceNote,
  WeeklyEpisode,
} from "@/lib/types";
import { partOfDay } from "@/lib/when";
import { TodayTab, type FamilyData } from "./TodayTab";
import { RadioTab } from "./RadioTab";
import { MemoriesTab } from "./MemoriesTab";
import { VoiceDropSheet } from "./VoiceDropSheet";
import { FamilySheet } from "./FamilySheet";
import { GroupChatTab } from "./GroupChatTab";
import { Message } from "./Message";

type TabKey = "today" | "group" | "radio" | "memories";

/** A number on a tab's own icon. */
const BADGE =
  "absolute -top-1.5 left-3 inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[9px] font-bold text-white";

// Morning, afternoon, evening and night
const GREETINGS: Record<SupportedLang, [string, string, string, string]> = {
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

export function KaapiCallApp() {
  const [tab, setTab] = useState<TabKey>("today");
  const [displayLang, setDisplayLang] = useState<SupportedLang>("en-IN");
  const [seniorMode, setSeniorMode] = useState(false);
  const [appMode, setAppMode] = useState<"live" | "demo">("demo");
  const [dropOpen, setDropOpen] = useState(false);
  const [familyOpen, setFamilyOpen] = useState(false);
  const [prefillReminder, setPrefillReminder] = useState<{
    memberId: string;
    title: string;
    key: number;
  } | null>(null);

  const [loading, setLoading] = useState(true); // until the family's real data has arrived once
  const [loadFailed, setLoadFailed] = useState(false);
  // Why the server stopped answering: the site password ran out, this person's link did, or their sample ended
  const [locked, setLocked] = useState<"password" | "link" | "ended" | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const loadedFor = useRef<string | null>(null); // the person this page shows, once it shows anyone
  const everLoaded = useRef(false);
  const loadCount = useRef(0);
  const newestLoad = useRef(0);
  const [family, setFamily] = useState<FamilyProfile | null>(null);
  const [members, setMembers] = useState<FamilyMember[]>([]);
  const [notes, setNotes] = useState<VoiceNote[]>([]);
  const [radar, setRadar] = useState<RadarCard[]>([]);
  const [callLogs, setCallLogs] = useState<CallLogEntry[]>([]);
  const [reminders, setReminders] = useState<CallReminder[]>([]);
  const [episodes, setEpisodes] = useState<WeeklyEpisode[]>([]);
  const [pickedEpisode, setPickedEpisode] = useState<string | null>(null); // a show's id, or a language
  // The sample's notes are written by hand, so nothing over them says they are live
  const isReal = session?.kind === "real";
  const canRadio = session !== null && canUse(session, "radio", "view");
  const canMemories = session !== null && canUse(session, "memories", "view");
  const shownTab = (tab === "radio" && !canRadio) || (tab === "memories" && !canMemories) ? "today" : tab;
  const ownShow = useMemo(
    () => (isReal ? familyShow(notes, members, displayLang, new Date()) : null),
    [isReal, notes, members, displayLang]
  );
  const shows = useMemo(
    () =>
      isReal
        ? ownShow
          ? [ownShow]
          : []
        : episodes.map((ep) => appendVisitorNotesToShow(ep, notes, members, ep.language)),
    [isReal, ownShow, episodes, notes, members]
  );
  const langInAddress = useRef(false);
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [stats, setStats] = useState<BackendStats | null>(null);
  const [liveConnected, setLiveConnected] = useState(false);
  const [restored, setRestored] = useState(0);

  /** Takes one person's family off the screen. What they haven't sent is elsewhere, marked with its owner. */
  function clearPerson() {
    loadedFor.current = null;
    stopSound();
    setSession(null); // closes the tabs and sheets
    setDropOpen(false);
    setFamilyOpen(false);
    setFamily(null);
    setMembers([]);
    setNotes([]);
    setRadar([]);
    setCallLogs([]);
    setReminders([]);
    setEpisodes([]);
    setPickedEpisode((picked) => (isSupportedLang(picked) ? picked : null)); // a language is from the web address
    setMemories([]);
    setStats(null);
    sayNow("");
  }

  /** The only place that decides whose family is on screen, or that nobody's is. */
  async function hydrateFromBackend(checkedTwice = false) {
    const thisLoad = ++loadCount.current;
    try {
      const res = await fetch("/api/state", { cache: "no-store" });
      const d = await res.json().catch(() => null);
      const stopped = d?.code === "no_session" || d?.code === "elder";
      if (!res.ok && !stopped) throw new Error(`State answered ${res.status}`);
      // An older answer that arrives late must not undo a newer one
      if (thisLoad < newestLoad.current) return;
      newestLoad.current = thisLoad;
      if (d.code === "no_session" && loadedFor.current && !checkedTwice) {
        // Resetting my own link cancels the old one just before this phone gets the new one. Look again
        // before clearing the page, because the new link is on it and is shown only once.
        window.setTimeout(() => hydrateFromBackend(true), 1000);
        return;
      }
      if (stopped) {
        if (d.ended === true) forgetSamples(null, true);
        showLinkStopped(d.code === "elder" ? "/elder" : "/start", d.ended === true);
        return;
      }
      if (loadedFor.current !== d.session.memberId) {
        clearPerson();
        const inSample = d.session.kind === "sample";
        if (inSample) markSample(d.session.memberId);
        forgetSamples(d.session.memberId, inSample);
        // A real person starts in their own language, unless the address asks for one
        const own = d.members?.find((m: FamilyMember) => m.id === d.session.memberId)?.preferredLang;
        if (!inSample && !langInAddress.current && isSupportedLang(own)) setDisplayLang(own);
      }
      loadedFor.current = d.session.memberId;
      everLoaded.current = true;
      setSession(d.session);
      setLocked(null);
      setLoadFailed(false);
      setAppMode(d.mode === "live" ? "live" : "demo");
      if (d.family) setFamily(d.family);
      if (Array.isArray(d.members) && d.members.length) setMembers(d.members);
      if (Array.isArray(d.notes)) setNotes(d.notes);
      if (Array.isArray(d.radar)) setRadar(d.radar);
      if (Array.isArray(d.callLogs)) setCallLogs(d.callLogs);
      if (Array.isArray(d.reminders)) setReminders(d.reminders);
      // Left out for a real family. Another person's link may have been opened, so clear what was here.
      setEpisodes(d.episodes ?? []);
      setMemories(d.memories ?? []);
      if (d.stats) setStats(d.stats);
      setLoading(false);
    } catch {
      // What is on screen stays. Before the first load that is a message, never the sample family.
      setLoadFailed(true);
    }
  }

  // Before anything is on screen there is nothing to lose, so go. After that only show a notice:
  // leaving the page by itself could throw away an unsent recording.
  function showLinkStopped(goTo: "/start" | "/elder", ended: boolean) {
    if (!everLoaded.current) {
      window.location.replace(goTo);
      return;
    }
    clearPerson();
    setLocked(ended ? "ended" : "link");
  }

  // Any request on this page can find that the password or the link stopped working, so watch them all
  // in one place. Tabs and sheets say whose they are with fetchAs. This adds it for the rest.
  useEffect(() => {
    const original = window.fetch;
    window.fetch = async (input, init) => {
      if (typeof input === "string" && input.startsWith("/api/") && input !== "/api/state") {
        const headers = new Headers(init?.headers);
        if (loadedFor.current && !headers.has("x-kaapi-me")) headers.set("x-kaapi-me", loadedFor.current);
        init = { ...init, headers };
      }
      const res = await original(input, init);
      if (res.status === 401) {
        const body = await res.clone().json().catch(() => null);
        if (body?.code !== "no_session") setLocked("password");
        else if (input !== "/api/state") hydrateFromBackend(); // finds out for sure
      }
      if (res.status === 409) hydrateFromBackend(); // show the person whose link is open now
      // A sample had its share. Every other form shows the server's words beside its button.
      if (res.status === 429 && (input === "/api/tts" || input === "/api/translate")) {
        sayNow((await res.clone().json().catch(() => null))?.error ?? "");
      }
      return res;
    };
    return () => {
      window.fetch = original;
    };
  }, []);

  // The password is entered, or a link opened, in another tab. So look again on coming back to this one.
  useEffect(() => {
    const lookAgain = () => {
      if (document.visibilityState === "visible") hydrateFromBackend();
      else flushWords();
    };
    // Opening the dialler counts as leaving in Chrome, but the page stays. No question in front of a call.
    let calledAt = -Infinity;
    const calling = (e: MouseEvent) => {
      if ((e.target as Element).closest('a[href^="tel:"]')) calledAt = performance.now();
    };
    const leaving = (e: BeforeUnloadEvent) => {
      flushWords();
      if (wouldLose() && performance.now() - calledAt > 2000) e.preventDefault(); // the browser asks first
    };
    document.addEventListener("click", calling, true);
    window.addEventListener("beforeunload", leaving);
    window.addEventListener("focus", lookAgain);
    window.addEventListener("pageshow", lookAgain); // the Back button can bring back an old page as it was
    document.addEventListener("visibilitychange", lookAgain);
    return () => {
      document.removeEventListener("click", calling, true);
      window.removeEventListener("beforeunload", leaving);
      window.removeEventListener("focus", lookAgain);
      window.removeEventListener("pageshow", lookAgain);
      document.removeEventListener("visibilitychange", lookAgain);
    };
  }, []);

  useUnsent();
  useEffect(() => {
    const me = loadedFor.current ?? "";
    const news = settleNotes(notes, me);
    if (news) sayNow(news);
    const older = settleRecaps(callLogs, me);
    if (older) sayNow(savedWith(older));
  }, [notes, callLogs, restored]);

  // A tab opens at its top, or Radar could hide the person who needs a call. On a phone the page scrolls.
  const content = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    window.scrollTo(0, 0);
    content.current?.scrollTo(0, 0);
  }, [shownTab]);

  // Live updates can stop for good when the server restarts, so ask too while a note or recap is being read
  const listening = [...notes, ...callLogs.flatMap((c) => c.recaps)].some((n) => n.status === "processing");
  useEffect(() => {
    if (!listening) return;
    const timer = window.setInterval(() => hydrateFromBackend(), 5000);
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
      langInAddress.current = true;
      setDisplayLang(l);
      if (t === "radio") setPickedEpisode(l);
    }
    if (s === "1" || s === "true") setSeniorMode(true);

    hydrateFromBackend();
  }, []);

  // Real-time Server-Sent Events sync across tabs / phones. Opened again when another person's link is
  // opened on this phone, or the page would go on listening to the first person's family.
  useEffect(() => {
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
        if (es.readyState === EventSource.CLOSED) {
          reopen = window.setTimeout(connect, 5000);
          hydrateFromBackend(); // finds out why, and says so
        }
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
  }, [session?.memberId]);

  // Tabs and sheets answer through this, so a late reply for the last person can't show in the next one's family
  const meId = session?.memberId ?? "";
  function mine<A extends unknown[]>(fn: (...args: A) => void) {
    return onlyWhile(meId, () => loadedFor.current, fn);
  }
  const say = mine(sayNow);
  const notSent = (typed = false) =>
    say(typed ? "Not sent. Your words are kept in Drop a voice note." : "Not sent. The recording is kept in Notes.");

  // What this person left unsent before the page was reloaded or closed
  useEffect(() => {
    if (!meId) return;
    load(meId).then((rows) => {
      restoreNotes(rows);
      restoreRecaps(rows);
      restoreStories(rows);
      setRestored((n) => n + 1);
    });
  }, [meId]);
  useEffect(() => {
    if (restored && waitingNotes(meId).length) say("A recording wasn't sent yet. It is in Notes.");
    else if (restored && waitingStories(meId).length) say("A story wasn't sent yet. It is in Memories.");
  }, [restored]);
  useEffect(() => settleStories(memories), [memories, restored]);

  const show = mine((d: FamilyData & { memories?: MemoryItem[] }) => {
    if (Array.isArray(d.members)) setMembers(d.members);
    if (Array.isArray(d.notes)) setNotes(d.notes);
    if (Array.isArray(d.radar)) setRadar(d.radar);
    if (Array.isArray(d.callLogs)) setCallLogs(d.callLogs);
    if (Array.isArray(d.reminders)) setReminders(d.reminders);
    if (Array.isArray(d.memories)) setMemories(d.memories);
    if (d.stats) setStats(d.stats);
  });

  function handleVoiceNoteCreated(updatedNotes: VoiceNote[]) {
    setNotes(updatedNotes);
    setTab("today");
    hydrateFromBackend();
    sayNow("Saved. Listening to it now.");
  }

  async function handleRetryNote(noteId: string) {
    try {
      const res = await fetchAs(meId, `/api/voice-note/${noteId}/retry`, { method: "POST" });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error);
      show(d);
      hydrateFromBackend();
    } catch (err) {
      say(whyFailed(err, "Could not try again."));
    }
  }

  async function handleDeleteNote(noteId: string) {
    try {
      const res = await fetchAs(meId, `/api/voice-note/${noteId}`, { method: "DELETE" });
      if (!res.ok) throw new Error();
      show(await res.json());
      say("Voice note removed");
    } catch {
      say("The note wasn't deleted. Please try again.");
    }
  }

  async function handleDeleteMemory(memoryId: string) {
    try {
      const res = await fetchAs(meId, `/api/memory/${memoryId}`, { method: "DELETE" });
      if (!res.ok) throw new Error();
      show(await res.json());
      say("Memory removed");
    } catch {
      say("The memory wasn't deleted. Please try again.");
    }
  }

  return (
    <div className="min-h-[100dvh] md:flex md:items-center md:justify-center md:gap-10 md:px-6 md:py-6">
      {/* Desktop Editorial Sidebar */}
      <aside className="hidden w-[340px] shrink-0 flex-col space-y-6 py-4 lg:flex">
        {/* Eyebrow + Brand Lockup */}
        <div>
          <span className="whitespace-nowrap text-[11px] font-medium text-[#9F3E1E]">
            Call Family More · 2026
          </span>

          <div className="mt-4 flex items-center gap-3.5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[#C2522D] text-[#FFF8EE]">
              <Radio className="h-6 w-6" />
            </div>
            <div>
              <h1 className="font-display text-4xl font-semibold leading-none tracking-tight text-[#231A14]">
                Kaapi &amp; Call
              </h1>
              <p className="mt-1 text-xs font-medium text-[#2F6B55]">
                {family && `${family.name} · ${members.length} members`}
              </p>
            </div>
          </div>

          <p className="mt-4 text-[14px] leading-[1.6] text-[#5B493B]">
            One warm circle across{" "}
            <strong className="font-semibold text-[#231A14]">10 Indian languages &amp; English</strong>.
            Send voice notes all week, and see who to call today.
          </p>
        </div>

        {/* This Week's Circle Card */}
        <div className="overflow-hidden rounded-2xl border border-[#E2D5C0] bg-[#FAF6EE] p-5">
          <div className="-mx-5 -mt-5 mb-4 border-b border-[#E8DCCA] bg-[#FAF6EE]">
            <img
              src="/art/sunday-radio-kaapi.jpg"
              alt="Brass filter kaapi tumbler beside a vintage tabletop radio"
              className="h-32 w-full object-cover object-center"
            />
          </div>
          <div className="mb-3.5 flex items-center justify-between border-b border-[#E8DCCA] pb-2.5">
            <p className="text-[11px] font-medium text-[#6E5B4B]">
              This week in your circle
            </p>
            {liveConnected && isReal && (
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
                <p className="font-display text-2xl font-semibold tabular-nums leading-none text-[#8A5A10]">
                  {stats.pendingRemindersToday}
                </p>
                <p className="mt-1.5 text-[11px] font-medium text-[#6E5B4B]">Due today</p>
              </button>
              <button
                type="button"
                onClick={() => setTab("group")}
                className="rounded-2xl border border-[#EFE6D8] bg-[#FAF5EC] p-3 text-left transition hover:border-[#C2522D]/40"
              >
                <p className="font-display text-2xl font-semibold tabular-nums leading-none text-[#9F3E1E]">
                  {stats.totalNotes}
                </p>
                <p className="mt-1.5 text-[11px] font-medium text-[#6E5B4B]">Voice notes</p>
              </button>
              {canRadio && !isReal && (
                <button
                  type="button"
                  onClick={() => setTab("radio")}
                  className="rounded-2xl border border-[#EFE6D8] bg-[#FAF5EC] p-3 text-left transition hover:border-[#231A14]/30"
                >
                  <p className="font-display text-2xl font-semibold tabular-nums leading-none text-[#231A14]">
                    {episodes.length}
                  </p>
                  <p className="mt-1.5 text-[11px] font-medium text-[#6E5B4B]">Sunday shows</p>
                </button>
              )}
            </div>
          ) : (
            !locked && <p className="text-xs text-[#6E5B4B]">Loading circle activity...</p>
          )}

          {/* Quick Explore Actions */}
          <div className="mt-3.5 flex flex-wrap gap-2 border-t border-[#EFE6D8] pt-3.5">
            {canRadio && !isReal && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setTab("radio");
                    setDisplayLang("kn-IN");
                    setSeniorMode(true);
                    setPickedEpisode("kn-IN");
                    sayNow("Previewing Ajji's Kannada Senior view");
                  }}
                  className="min-h-11 rounded-xl bg-[#231A14] px-3 text-[11px] font-semibold text-[#FAF5EC] transition hover:bg-[#3A281E]"
                >
                  Try Ajji View · ಕನ್ನಡ
                </button>
                <a
                  href="/elder"
                  className="inline-flex min-h-11 items-center rounded-xl border border-[#2F6B55]/40 bg-[#2F6B55]/10 px-3 text-[11px] font-semibold text-[#225241] transition hover:bg-[#2F6B55]/20"
                >
                  Try Elder Page
                </a>
              </>
            )}
            <button
              type="button"
              onClick={() => setFamilyOpen(true)}
              className="min-h-11 rounded-xl border border-[#DFC9A6] bg-[#FAF5EC] px-3 text-[11px] font-semibold text-[#231A14] transition hover:border-[#2F6B55]"
            >
              {session?.kind === "sample" ? "See the family" : "Manage Circle"}
            </button>
          </div>
        </div>

        {/* Crisp Powered-By Strip */}
        <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-medium text-[#6E5B4B]">
          {isReal && (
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
          )}
          <span className="rounded-full border border-[#E4D5BF] bg-[#FFFBF4]/70 px-2 py-0.5">
            Saaras v4
          </span>
          <span className="rounded-full border border-[#E4D5BF] bg-[#FFFBF4]/70 px-2 py-0.5">
            Prism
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
        <header className="sticky top-0 z-20 border-b border-[#E8DCCA] bg-[#FAF6EE] px-4 pb-3 pt-4">
          <div className="flex flex-wrap items-center justify-between gap-x-1 gap-y-2">
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#C2522D] text-white">
                <Radio className="h-4.5 w-4.5" />
              </div>
              <div>
                <h1 className="font-display text-lg font-bold leading-none text-[#231A14]">
                  Kaapi &amp; Call
                </h1>
                {isReal && (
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
                )}
                {session?.kind === "sample" && (
                  <span className="mt-1 block w-fit rounded-full bg-[#D99429]/20 px-2 py-0.5 text-[10px] font-bold text-[#8A5A10]">
                    Sample family
                  </span>
                )}
              </div>
            </div>

            <div className="flex items-center gap-1">
              <select
                value={displayLang}
                onChange={(e) => setDisplayLang(e.target.value as SupportedLang)}
                aria-label="Choose display language (10 Indian languages + English)"
                className="h-11 w-[5.6rem] rounded-xl border border-[#E8DCCA] bg-[#FFFBF4] px-1 text-[11px] font-bold text-[#231A14] focus:border-[#C2522D] focus:outline-none"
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
                title={session?.kind === "sample" ? "See the family" : "Manage family circle"}
                aria-label={session?.kind === "sample" ? "See the family" : "Manage family circle"}
                className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#E8DCCA] bg-[#FFFBF4] text-[#6E5B4B] hover:border-[#2F6B55] hover:text-[#2F6B55]"
              >
                <Users className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={() => setSeniorMode((s) => !s)}
                title="Toggle larger elder-friendly Senior Mode"
                aria-label="Toggle Senior Mode"
                className={`flex h-11 w-11 items-center justify-center rounded-xl border transition ${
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
          ref={content}
          className={`no-scrollbar flex-1 px-4 pt-3 ${
            // On a phone the whole page scrolls. A second scrolling box here would stop Call from staying in reach.
            shownTab === "group" ? "flex flex-col overflow-hidden" : "overflow-x-clip md:overflow-y-auto"
          }`}
        >
          <div className="mb-3 flex shrink-0 items-center justify-between px-0.5 text-[11px] font-medium text-[#6E5B4B]">
            <span>
              {session
                ? GREETINGS[displayLang][partOfDay(new Date(), members.find((m) => m.id === meId)?.timezone)]
                : "Welcome back"}
            </span>
            {liveConnected && isReal && (
              <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#2F6B55]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#2F6B55]" />
                Real-time
              </span>
            )}
          </div>
          {loading && loadFailed ? (
            <div className="flex h-48 flex-col items-center justify-center gap-3 text-sm text-[#6E5B4B]">
              <p>We couldn&apos;t load your family.</p>
              <button
                type="button"
                onClick={() => hydrateFromBackend()}
                className="min-h-11 rounded-xl bg-[#C2522D] px-4 font-semibold text-white"
              >
                Try again
              </button>
            </div>
          ) : locked === "link" || locked === "ended" ? null : loading || !session ? (
            <div className="flex h-48 flex-col items-center justify-center gap-2 text-xs text-[#6E5B4B]">
              <Loader2 className="h-5 w-5 animate-spin text-[#C2522D]" />
              Loading family circle...
            </div>
          ) : (
            // A new person starts with fresh tabs, so nothing half typed by the last one is left behind
            <React.Fragment key={session.memberId}>
              {shownTab === "today" && (
                <TodayTab
                  session={session}
                  members={members}
                  radar={radar}
                  notes={notes}
                  callLogs={callLogs}
                  reminders={reminders}
                  stats={stats}
                  displayLang={displayLang}
                  seniorMode={seniorMode}
                  onOpenDrop={() => setDropOpen(true)}
                  onOpenFamily={() => setFamilyOpen(true)}
                  onJumpToRadio={canRadio ? () => setTab("radio") : undefined}
                  onData={show}
                  onDeleteNote={handleDeleteNote}
                  onRetryNote={handleRetryNote}
                  onSay={say}
                  prefillReminder={prefillReminder}
                  onClearPrefillReminder={() => setPrefillReminder(null)}
                  onRemindersChanged={mine((updated, msg) => {
                    setReminders(updated);
                    hydrateFromBackend();
                    sayNow(msg);
                  })}
                />
              )}

              {shownTab === "group" && (
                <GroupChatTab
                  session={session}
                  members={members}
                  notes={notes}
                  displayLang={displayLang}
                  seniorMode={seniorMode}
                  onNotSent={notSent}
                  onMessageCreated={mine((updatedNotes, msg) => {
                    setNotes(updatedNotes);
                    hydrateFromBackend();
                    sayNow(msg);
                  })}
                  onDeleteNote={handleDeleteNote}
                  onRetryNote={handleRetryNote}
                  onOpenDrop={() => setDropOpen(true)}
                  onJumpToRadio={canRadio ? () => setTab("radio") : undefined}
                  onNotesUpdated={mine((updatedNotes) => setNotes(updatedNotes))}
                  onRemindFromNote={(note) => {
                    const summary = (note.englishSummary || note.originalTranscript || "").trim();
                    setPrefillReminder({
                      memberId: note.memberId,
                      title: summary ? `Follow up: ${summary}`.slice(0, 140) : "Check in",
                      key: Date.now(),
                    });
                    setTab("today");
                  }}
                />
              )}

              {shownTab === "radio" && isReal && !ownShow && (
                <div className="rounded-2xl border border-[#E8DCCA] bg-[#FFFBF4] p-5 text-center">
                  <h2 className="font-display text-xl font-semibold text-[#231A14]">No show yet</h2>
                  <p className="mt-2 text-sm leading-relaxed text-[#5B493B]">
                    The radio plays your family&apos;s voice notes from the last 7 days, and there are none yet.
                  </p>
                  <button
                    type="button"
                    onClick={() => setDropOpen(true)}
                    className="mt-4 min-h-11 rounded-xl bg-[#C2522D] px-4 text-sm font-semibold text-white hover:bg-[#AE4725] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#231A14]"
                  >
                    Send a voice note
                  </button>
                </div>
              )}

              {shownTab === "radio" && shows.length > 0 && (
                <RadioTab
                  session={session}
                  episode={chooseEpisode(shows, pickedEpisode)}
                  episodes={shows}
                  members={members}
                  notes={notes}
                  quiet={dropOpen}
                  displayLang={displayLang}
                  seniorMode={seniorMode}
                  appMode={appMode}
                  onChangeLang={setDisplayLang}
                  onSelectEpisode={(ep) => setPickedEpisode(ep.id)}
                  onEpisodeGenerated={mine((ep, archive) => {
                    setPickedEpisode(ep.id);
                    setEpisodes(archive);
                    hydrateFromBackend();
                    sayNow("Fresh Sunday edition saved to archive!");
                  })}
                  onNotSent={notSent}
                  onQuickReplySaved={mine((msg) => {
                    hydrateFromBackend();
                    sayNow(msg);
                  })}
                />
              )}

              {shownTab === "memories" && (
                <MemoriesTab
                  meId={meId}
                  canChange={canUse(session, "memories", "change")}
                  memories={memories}
                  members={members}
                  displayLang={displayLang}
                  seniorMode={seniorMode}
                  onMemoriesUpdated={mine((updated, msg) => {
                    setMemories(updated);
                    hydrateFromBackend();
                    sayNow(msg);
                  })}
                  onDeleteMemory={handleDeleteMemory}
                  onError={say}
                />
              )}
            </React.Fragment>
          )}
        </div>

        {/* Bottom Mobile Navigation (Radar first) */}
        <nav className="sticky bottom-0 z-20 grid auto-cols-fr grid-flow-col border-t border-[#E8DCCA] bg-[#FFFBF4] px-1.5 pb-2 pt-2">
          <button
            type="button"
            onClick={() => setTab("today")}
            className={`flex flex-col items-center gap-1 rounded-2xl py-1.5 transition ${
              shownTab === "today" ? "text-[#9F3E1E]" : "text-[#6E5B4B]"
            }`}
          >
            <span className="relative">
              <PhoneCall className="h-5 w-5" />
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
                    className={`${BADGE} bg-[#C2522D]`}
                  >
                    {dueCount}
                  </span>
                );
              })()}
            </span>
            <span className="text-[10px] font-bold">Radar</span>
          </button>

          <button
            type="button"
            onClick={() => setTab("group")}
            className={`flex flex-col items-center gap-1 rounded-2xl py-1.5 transition ${
              shownTab === "group" ? "text-[#9F3E1E]" : "text-[#6E5B4B]"
            }`}
          >
            <span className="relative">
              <MessageCircleHeart className="h-5 w-5" />
              {notes.length > 0 && <span className={`${BADGE} bg-[#2F6B55]`}>{notes.length}</span>}
            </span>
            <span className="text-[10px] font-bold">Notes</span>
          </button>

          {canRadio && (
            <button
              type="button"
              onClick={() => setTab("radio")}
              className={`flex flex-col items-center gap-1 rounded-2xl py-1.5 transition ${
                shownTab === "radio" ? "text-[#9F3E1E]" : "text-[#6E5B4B]"
              }`}
            >
              <Radio className="h-5 w-5" />
              <span className="text-[10px] font-bold">Radio</span>
            </button>
          )}

          {canMemories && (
            <button
              type="button"
              onClick={() => setTab("memories")}
              className={`flex flex-col items-center gap-1 rounded-2xl py-1.5 transition ${
                shownTab === "memories" ? "text-[#9F3E1E]" : "text-[#6E5B4B]"
              }`}
            >
              <Images className="h-5 w-5" />
              <span className="text-[10px] font-bold">Memories</span>
            </button>
          )}
        </nav>
      </main>

      <Message />

      {/* Opens a new tab on purpose, so an unsent recording on this page survives. Above the sheets. */}
      {locked && (
        <div
          role="alert"
          className="fixed inset-x-4 top-4 z-[60] mx-auto flex max-w-[400px] items-center justify-between gap-3 rounded-xl border border-[#3B2E25] bg-[#241B15] px-4 py-3 text-sm text-[#FAF5EC] shadow-md"
        >
          <span>
            {locked === "ended"
              ? "This sample has ended. Each one lasts up to 24 hours. You can open a new one."
              : locked === "link"
                ? "This phone can't show your family any more. Open your private link again."
                : "Enter the site password again."}
            {locked !== "ended" &&
              (hasNotes() || hasRecording() || hasStories()) &&
              " Your recording is kept here. Come back to this tab to send it."}
          </span>
          <a
            href={
              locked !== "password"
                ? "/start"
                : `/unlock?next=${encodeURIComponent(window.location.pathname + window.location.search)}`
            }
            target="_blank"
            rel="noopener"
            className="inline-flex min-h-11 shrink-0 items-center rounded-xl bg-[#C2522D] px-3 font-semibold text-white"
          >
            Open
          </a>
        </div>
      )}

      {/* Modals / Sheets. New ones for each person, like the tabs. One key around both, because two
          neighbours with the same key would leave the last person's sheet on screen. */}
      {session && (
        <React.Fragment key={session.memberId}>
          <VoiceDropSheet
            session={session}
            open={dropOpen}
            onClose={mine(() => setDropOpen(false))}
            members={members}
            appMode={appMode}
            onCreated={mine(handleVoiceNoteCreated)}
            onNotSent={notSent}
          />
          <FamilySheet
            session={session}
            open={familyOpen}
            onClose={() => setFamilyOpen(false)}
            family={family}
            members={members}
            onFamilyRenamed={mine((f) => {
              setFamily(f);
              sayNow(`Renamed circle to "${f.name}"`);
            })}
            onMembersChanged={mine((updated, msg) => {
              setMembers(updated);
              hydrateFromBackend();
              sayNow(msg);
            })}
          />
        </React.Fragment>
      )}
    </div>
  );
}
