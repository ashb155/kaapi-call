// Checks, from outside, that one family can't reach another. Use two made-up test families.
//
// How to run (PowerShell). Easiest: run it and answer the hidden prompts.
//   node scripts/privacy-check.mjs https://your-site.example
//
// Or set the variables first. Read-Host keeps them out of the shell history:
//   function Read-Secret($label) { [Net.NetworkCredential]::new('', (Read-Host $label -AsSecureString)).Password }
//   $env:SITE_PASSWORD = Read-Secret 'Site password'
//   $env:FAMILY_A_LINK = Read-Secret 'Family A private link (a caller)'
//   $env:FAMILY_B_LINK = Read-Secret 'Family B private link (a caller)'
//   node scripts/privacy-check.mjs https://your-site.example
//   Remove-Item Env:SITE_PASSWORD, Env:FAMILY_A_LINK, Env:FAMILY_B_LINK
//
// Family A needs one test note with a recording already. Leave family B without a note, and give the two
// families different names, cities and relations. The check costs no Sarvam credits.
// Exit code: 0 all passed, 1 something failed, 2 not run or not complete.
// A run that stops without a last line saying PASSED, FAILED or NOT COMPLETE has not passed. Run it again,
// and remove any person or reminder named 'Privacy check' from family A.
// Needs Node 22 or newer. No packages. It never prints a link, password, cookie, name, number or note.

import { randomBytes, randomInt } from "node:crypto";
import { existsSync, readdirSync } from "node:fs";
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import { fileURLToPath } from "node:url";

const REQUEST_MS = 8000;
const RUN_MS = 41_000; // then the clean-up has CLEANUP_MS more, so the whole run stays under a minute
const CLEANUP_MS = 8_000;
// Words that two test families could easily both use
const COMMON = new Set("amma appa ajji ajja mom mum dad papa mummy anna akka nani nana dadi dada paati thatha grandma grandpa family test person member".split(" "));
// Fields that hold a setting, not anyone's words
const SETTINGS = new Set("status role kind mood urgency mode source sourceMode sourceLabel recurrence group outcome worry failReason accentColor language storyLanguage preferredLang voiceGender timezone country docAiStatus".split(" "));

// The routes under src/app/api that are tried below, and those that can't be tried safely
const TRIED = "ask calls calls/[id] calls/recap calls/recap/[id]/retry calls/recap/[id]/dismiss elder episode events links media/[category]/[filename] members members/[id] memory memory/[id] memory-story reminders reminders/[id] state unlock voice-note/[id] voice-note/[id]/retry".split(" ");
const NOT_TRIED = {
  tts: "speech",
  translate: "translation",
  "voice-note": "uploads",
  families: "public, starts a new family",
  family: "takes no other family's id",
  status: "public",
};

/** Ends the run with a fixed message. Nothing from the site or the user goes into one. */
class Stop extends Error {}

const results = { PASS: 0, FAIL: 0, SKIP: 0 };
const uncached = new Set(); // names of replies that a cache could keep
let privateSeen = 0;
const shownToB = []; // every reply family B got, errors included
let sessionOfB = ""; // family B's own session cookie
let otherSession = false; // a reply tried to sign family B in as someone else
const interrupted = new AbortController(); // Ctrl+C
const unproved = []; // what this run couldn't try on family A's data, listed at the end

function report(result, name, why = "") {
  results[result]++;
  console.log(`${result}  ${name}${why && ` (${why})`}`);
}
const check = (name, ok, why) => report(ok ? "PASS" : "FAIL", name, ok ? "" : why);

let origin = "";
let deadline; // for the whole run, started once any typing is done

async function request(path, { cookies = [], method = "GET", headers = {}, body, signal } = {}) {
  const jar = cookies.filter(Boolean).join("; ");
  let res;
  try {
    res = await fetch(origin + path, {
      method,
      body,
      headers: { ...headers, ...(jar && { cookie: jar }) },
      redirect: "manual",
      signal: signal ?? AbortSignal.any([deadline, AbortSignal.timeout(REQUEST_MS)]),
    });
  } catch (err) {
    // The error itself can hold the address, and with it a link
    throw new Stop(err?.name === "TimeoutError" ? "The site took too long to answer." : "Could not reach the site.");
  }
  const cache = res.headers.get("cache-control") ?? "";
  const cdn = res.headers.get("cdn-cache-control");
  if (/public|s-maxage/i.test(cache) || (cdn && !/private|no-store/i.test(cdn))) {
    const part = path.split("/");
    uncached.add((part[1] === "api" ? part[2] : part[1]) || "home page"); // never the whole path
  }
  return res;
}

/** Keeps a reply family B got, headers and all, to be searched at the end. */
function seenByB(res, text) {
  const values = [];
  for (const [name, value] of res.headers) {
    if (name === "date" || value.split(";")[0] === sessionOfB) continue;
    if (name === "set-cookie" && /^kc_session=[^;]/.test(value)) otherSession = true;
    values.push(value);
    try {
      values.push(decodeURIComponent(value));
    } catch {}
  }
  shownToB.push(`${values.join("\t").replaceAll("\n", " ")}\n${text}`);
}

/** A request whose reply is read at once. `label` marks a reply that holds private data. */
async function get(path, options = {}, label) {
  const res = await request(path, options);
  const text = await res.text().catch(() => "");
  if (options.isB) seenByB(res, text);
  if (label && res.ok) cacheCheck(label, res);
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {}
  return { status: res.status, size: text.length, data };
}

function cacheCheck(label, res) {
  privateSeen++;
  const rules = (res.headers.get("cache-control") ?? "").toLowerCase().split(",").map((rule) => rule.trim());
  if (!rules.includes("private") || !rules.includes("no-store")) uncached.add(label);
}

const sendJson = (method, value) => ({
  method,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(value),
});

const cookieFrom = (res, name) =>
  res.headers.getSetCookie().map((c) => c.split(";")[0]).find((c) => c.startsWith(`${name}=`) && c.length > name.length + 1);

function hidden(label) {
  if (!process.stdin.isTTY) throw new Stop("No terminal to ask in. Set SITE_PASSWORD, FAMILY_A_LINK and FAMILY_B_LINK.");
  return new Promise((resolve) => {
    process.stdout.write(`${label} (hidden): `);
    const output = new Writable({ write: (_chunk, _encoding, done) => done() });
    const rl = createInterface({ input: process.stdin, output, terminal: true });
    rl.on("SIGINT", () => process.exit(130));
    rl.question("", (answer) => {
      rl.close();
      process.stdout.write("\n");
      resolve(answer);
    });
  });
}

function siteOrigin(args) {
  const usage = "Give one thing: the site address, such as https://your-site.example. Never put a link or password there.";
  if (args.length !== 1 || !URL.canParse(args[0])) throw new Stop(usage);
  const url = new URL(args[0]);
  if (url.pathname !== "/" || url.search || url.hash || url.username || url.password) throw new Stop(usage);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) {
    throw new Stop("Use https. Plain http is only for localhost.");
  }
  return url.origin;
}

/** The token out of a private link, a /f/ path or the bare token. */
function tokenFrom(value, which) {
  const text = value.trim();
  if (/^[\w-]+$/.test(text)) return text;
  const url = URL.canParse(text, origin) ? new URL(text, origin) : null;
  const token = url && /^\/f\/([\w-]+)\/?$/.exec(url.pathname)?.[1];
  if (!token) throw new Stop(`Family ${which}'s link doesn't look like a private link.`);
  if (url.origin !== origin) throw new Stop(`Family ${which}'s link is for a different site.`);
  return token;
}

async function openLink(token, site, which) {
  const res = await request(`/f/${token}`, { cookies: [site] });
  const text = await res.text().catch(() => "");
  if (which === "B") {
    sessionOfB = cookieFrom(res, "kc_session") ?? "";
    seenByB(res, text);
  }
  const to = pathOf(res);
  if (to === "/unlock") throw new Stop("The site asks for its password. Set SITE_PASSWORD.");
  if (to === "/elder") throw new Stop(`Family ${which}'s link is an elder's. Use a caller's link.`);
  const session = cookieFrom(res, "kc_session");
  if (res.status !== 303 || !session) throw new Stop(`Family ${which}'s link didn't open. Check it, or reset it.`);
  return session;
}

/** Where a redirect goes, without the host: a proxy may make it absolute. */
function pathOf(res) {
  const to = res.headers.get("location");
  return to && URL.canParse(to, origin) ? new URL(to, origin).pathname : "";
}

/** Every string in a reply, with the key it sits under. */
function* strings(value, key = "", parent = "") {
  if (typeof value === "string") yield [key, value, parent];
  else if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) yield* strings(v, Array.isArray(value) ? key : k, key);
  }
}

const sentences = new Intl.Segmenter("en", { granularity: "sentence" });

/** What a text is, for the report. Words are searched for sentence by sentence too, as Radar quotes one. */
function kindOf(key, parent) {
  if (parent === "translations" || key === "originalTranscript" || key === "englishSummary") return "note words";
  if (parent === "recaps" && key === "text") return "recap words";
  if (parent === "callLogs" && key === "note") return "recap words";
  if (key === "quote") return "quotes";
  if (key === "name") return "names";
  return /(^id|Id)$/.test(key) ? "ids" : "other texts";
}

/**
 * What must never turn up for family B: every text in family A's state, sorted by kind.
 * `namesOfB` are family B's own names, which two test families may well share.
 */
function addSecrets(found, state, namesOfB, tag) {
  const add = (kind, value) => (found.kinds[kind] ??= new Set()).add(value.toLowerCase());
  for (const [key, raw, parent] of strings(state)) {
    const value = raw.trim();
    if (!value || value.toLowerCase().includes(tag)) continue; // the test items are searched for by their tag
    if (SETTINGS.has(key) || /^\d{4}-\d\d-\d\d(T|$)|^[a-z]{2}-[A-Z]{2}$|^#[0-9a-f]{6}$/i.test(value)) {
      found.skipped.add(value);
    } else if (key === "phone") {
      const digits = value.replace(/\D/g, "");
      if (digits.length >= 6) add("phone numbers", digits);
    } else if (value.startsWith("/api/media/")) {
      add("file names", value.split("/").at(-1));
    } else {
      const kind = kindOf(key, parent);
      const parts = [value];
      if (kind === "names") parts.push(...value.split(/\s+/));
      if (kind.endsWith("words") || kind === "quotes") {
        parts.push(...[...sentences.segment(value)].map((s) => s.segment.trim()).filter((s) => s.length >= 10));
      }
      for (const part of parts) {
        const low = part.toLowerCase();
        if (part.length < 3 || COMMON.has(low) || (kind === "names" && namesOfB.has(low))) found.skipped.add(part);
        else add(kind, part.length > 20 && part.includes(" ") ? part.slice(0, 20) : part);
      }
    }
  }
}

/** Which kinds of A's data are in any reply to B. */
function leakedKinds(found, replies, extras) {
  const decoded = replies.flatMap((text) => {
    try {
      return [...strings(JSON.parse(text.slice(text.indexOf("\n") + 1)))].map(([, v]) => v);
    } catch {
      return [];
    }
  });
  const hay = [...replies, ...decoded].join("\n").toLowerCase();
  const digits = hay.replace(/(?<=\d)[\s().+-]+(?=\d)/g, ""); // phone numbers, however they are spaced
  const has = (value) => {
    if (value.length >= 20) return hay.includes(value);
    const exact = value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(?<![\\p{L}\\p{N}])${exact}(?![\\p{L}\\p{N}])`, "u").test(hay);
  };
  const leaked = Object.entries(found.kinds)
    .filter(([kind, set]) => [...set].some((v) => (kind === "phone numbers" ? digits.includes(v) : has(v))))
    .map(([kind]) => kind);
  for (const [kind, value] of extras) {
    if ((kind === "test phone number" ? digits : hay).includes(value.toLowerCase())) leaked.push(kind);
  }
  return leaked;
}

/** Opens a live stream and keeps what it sends. One that doesn't open is returned closed and empty. */
async function listen(cookies) {
  const stop = new AbortController();
  const heard = { text: "", closed: false, stop: () => stop.abort() };
  const slow = setTimeout(() => stop.abort(), 5000);
  let res;
  try {
    res = await request("/api/events", { cookies, signal: AbortSignal.any([stop.signal, deadline]) });
  } catch {
  } finally {
    clearTimeout(slow);
  }
  if (res?.status !== 200) {
    stop.abort();
    heard.closed = true;
    return heard;
  }
  cacheCheck("live updates", res);
  heard.res = res;
  (async () => {
    const decoder = new TextDecoder();
    for await (const chunk of res.body) heard.text += decoder.decode(chunk, { stream: true });
  })()
    .catch(() => {})
    .finally(() => (heard.closed = true));
  return heard;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(test, ms) {
  for (const end = Date.now() + ms; !test() && Date.now() < end; ) await sleep(100);
  return test();
}

/** Removes what this run added to family A, then reads A again to be sure. */
async function cleanUp(asA, tag, added, goneByB, member, first) {
  const limit = AbortSignal.timeout(CLEANUP_MS); // its own time, even when the run's is up
  const call = (path, method = "GET") =>
    get(path, { ...asA, method, signal: AbortSignal.any([limit, AbortSignal.timeout(5000)]) }).catch(() => ({ status: 0 }));
  let vanished = false;
  for (const path of added) {
    const { status } = await call(path, "DELETE");
    if (status === 404 && !goneByB.has(path)) vanished = true;
  }
  const foreign = new Set(); // in family A now, and not put there by this script
  const callUnknown = !added.some((path) => path.startsWith("/api/calls/"));
  async function find() {
    const [state, list] = await Promise.all([call("/api/state"), call("/api/reminders")]);
    const { members, notes, callLogs } = state.data ?? {};
    const reminders = list.data?.reminders;
    if (![members, notes, callLogs, reminders].every(Array.isArray)) return null;
    const people = members.filter((m) => m.name?.includes(tag));
    const theirs = new Set([...people.map((m) => m.id), member].filter(Boolean));
    const found = [
      ...callLogs.filter((c) => theirs.has(c.memberId)).map((c, i) => [`/api/calls/${c.id}`, callUnknown && i === 0]),
      ...reminders
        .filter((r) => r.title?.includes(tag) || theirs.has(r.memberId))
        .map((r) => [`/api/reminders/${r.id}`, r.title === `Privacy check ${tag}t`]),
      ...(state.data.memories ?? [])
        .filter((m) => m.title?.includes(tag) || theirs.has(m.memberId))
        .map((m) => [`/api/memory/${m.id}`, m.title === `Privacy check ${tag}m`]),
      ...people.map((m) => [`/api/members/${m.id}`, m.name === `Privacy check ${tag}n`]),
    ];
    for (const [path, ours] of found) if (!ours && !added.includes(path)) foreign.add(path);
    // Anything else that is new since the run began is only reported: it may be someone's real work
    for (const [kind, now] of Object.entries({ members, notes, callLogs, reminders, memories: state.data.memories ?? [] })) {
      const had = new Set((first[kind] ?? []).map((item) => item.id));
      for (const item of now) {
        const path = `/api/${{ callLogs: "calls", memories: "memory" }[kind] ?? kind}/${item.id}`;
        if (!had.has(item.id) && !found.some(([known]) => known === path) && !added.includes(path)) foreign.add(path);
      }
    }
    return found.map(([path]) => path);
  }
  let left = await find();
  if (left?.length) {
    for (const path of left) await call(path, "DELETE");
    left = await find();
  }
  check(
    "family A gained nothing the script didn't add",
    !foreign.size,
    `${foreign.size} new, such as a reminder, call or person. Unless someone was using family A just now, it was written from outside`
  );
  if (vanished) report("FAIL", "the test items stayed in family A until the script removed them", "one had already gone");
  check(
    "nothing the script added is left in family A",
    left?.length === 0,
    "could not confirm it. Look in family A for a person or reminder whose name starts 'Privacy check' and remove it"
  );
}

/** Names every route this script neither tries nor knows about, so a new one can't go unnoticed. */
function checkRoutes() {
  const api = fileURLToPath(new URL("../src/app/api/", import.meta.url));
  if (!existsSync(api)) {
    report("SKIP", "new routes", "there is no src/app/api beside this script, so run it from the repo");
    return;
  }
  for (const file of readdirSync(api, { recursive: true })) {
    const name = file.replaceAll("\\", "/");
    if (!/(^|\/)route\.(ts|tsx|js|mjs)$/.test(name)) continue;
    const route = name.replace(/\/?route\.\w+$/, "");
    if (!TRIED.includes(route) && !(route in NOT_TRIED)) report("SKIP", `/api/${route}`, "this check doesn't cover it yet");
  }
}

async function run() {
  origin = siteOrigin(process.argv.slice(2));
  console.log(`Privacy check for ${origin}
Use two made-up test families, never real ones. It briefly adds a test person, reminder and
call to family A and removes them, and tries (expecting to fail) to change A's things as family B.
If there is no PASSED or FAILED line at the end, it crashed. Run it again.
`);
  const password = (process.env.SITE_PASSWORD ?? (await hidden("Site password, or Enter if none"))).trim();
  const tokenA = tokenFrom(process.env.FAMILY_A_LINK || (await hidden("Family A link")), "A");
  const tokenB = tokenFrom(process.env.FAMILY_B_LINK || (await hidden("Family B link")), "B");
  if (tokenA === tokenB) throw new Stop("The same link was given twice. Give one for each family.");

  process.on("SIGINT", () => {
    console.log("Stopping. Removing the test items first.");
    interrupted.abort();
  });
  deadline = AbortSignal.any([interrupted.signal, AbortSignal.timeout(RUN_MS)]);

  let site;
  if (password) {
    const res = await request("/api/unlock", { method: "POST", body: new URLSearchParams({ password }) });
    await res.arrayBuffer();
    site = cookieFrom(res, "kc_site");
    if (!site) throw new Stop("The site password didn't work. Wait a minute before trying often.");
  }
  const a = [site, await openLink(tokenA, site, "A")];
  const b = [site, await openLink(tokenB, site, "B")];
  const asA = { cookies: a };
  const asB = { cookies: b, isB: true };

  // Is it safe to run?
  const stateA = await get("/api/state", asA, "A's state");
  const firstB = await get("/api/state", asB, "B's state");
  for (const [which, reply] of [["A", stateA], ["B", firstB]]) {
    const session = reply.data?.session;
    if (reply.status !== 200 || !session?.familyId) throw new Stop(`Could not read family ${which}'s state.`);
    if (session.kind !== "real") throw new Stop(`Family ${which}'s link opens the sample. Use a made-up test family.`);
  }
  const { familyId: familyA, memberId: meA } = stateA.data.session;
  const { familyId: familyB, memberId: meB } = firstB.data.session;
  if (familyA === familyB && meA === meB) {
    report("FAIL", "two different links open two different people", "either both links are the same person's, or the site is mixing families up");
    throw new Stop("Stopped before changing anything.");
  }
  if (familyA === familyB) throw new Stop("Both links open the same family.");
  const withAudio = (stateA.data.notes ?? []).filter((n) => n.audioUrl?.startsWith("/api/media/"));
  const note = withAudio.find((n) => n.status === "ready") ?? withAudio[0];
  if (!note) throw new Stop("Send one short test note from family A first.");
  const audio = note.audioUrl;
  const notePath = `/api/voice-note/${note.id}`;
  // A recap costs credits, so one is never made here. Retry and dismiss leave a finished one as it is.
  const recap = (stateA.data.callLogs ?? []).flatMap((c) => c.recaps ?? []).find((r) => r.status === "ready")?.id;

  const tag = `zq${randomBytes(4).toString("hex")}`;
  const phone = `+999 ${randomInt(1e8, 1e9)}`;
  const namesOfB = new Set(
    [...(firstB.data.members ?? []).map((m) => m.name), firstB.data.family?.name]
      .filter(Boolean)
      .flatMap((name) => [name, ...name.split(/\s+/)])
      .map((name) => name.toLowerCase())
  );
  const secrets = { kinds: {}, skipped: new Set() };
  addSecrets(secrets, stateA.data, namesOfB, tag);
  let sawB = false; // B's state and reminders were read properly after the test items were added
  let finished = false;

  checkRoutes();

  try {
    // Checks that change nothing are sent together, so a slow connection still finishes in time
    // No session
    const nobody = "/api/reminders/privacy-check-no-such-id";
    const strangers = [["no cookie", []], ...(site ? [["only the site password", [site]]] : [])];
    const barred = strangers.flatMap(([who, cookies]) =>
      [["state", "/api/state"], ["A's audio link", audio], ["the elder page", "/api/elder"], ["a write", nobody, "DELETE"]].map(async ([what, path, method]) => {
        const { status } = await get(path, { cookies, method });
        return [`${who}: ${what} is refused`, status === 401, `expected 401, got ${status}`];
      })
    );
    for (const result of await Promise.all(barred)) check(...result);
    if (site) {
      const home = await request("/");
      await home.arrayBuffer();
      check("the home page asks for the site password", pathOf(home) === "/unlock", `got ${home.status}`);
    }
    const wrong = randomBytes(32).toString("base64url");
    const opened = await request(`/f/${wrong}`, { cookies: [site] });
    await opened.arrayBuffer();
    const after = await get("/api/state", { cookies: [site, `kc_session=${wrong}`] });
    check(
      "a wrong link gives no session",
      opened.status === 303 && !cookieFrom(opened, "kc_session") && after.status === 401,
      `link answered ${opened.status}, state then ${after.status}`
    );

    // A's own copy first: a broken link must not pass as a safe one
    const own = await get(audio, asA, "A's audio");
    check("family A can play its own recording", own.status === 200 && own.size > 0, `got ${own.status}`);
    const whole = await get(audio, asB);
    check("family B can't open A's recording", whole.status === 404, `expected 404, got ${whole.status}`);
    const parts = ["bytes=0-9", "bytes=0-", "bytes=-10"].map(async (range) => {
      const headers = { range };
      const [mine, theirs] = await Promise.all([get(audio, { ...asA, headers }, "part of A's audio"), get(audio, { ...asB, headers })]);
      return [`family B can't open part of it (${range})`, mine.status === 206 && theirs.status === 404, `A got ${mine.status}, B got ${theirs.status}`];
    });
    for (const result of await Promise.all(parts)) check(...result);
    const others = [...new Set([...strings(stateA.data)].map(([, v]) => v).filter((v) => v.startsWith("/api/media/") && v !== audio))].slice(0, 5);
    if (!others.length) unproved.push("Family A's other saved files: it has none besides that recording.");
    for (const [i, url] of others.entries()) {
      const mine = (await get(url, asA, "A's other files")).status;
      const theirs = (await get(url, asB)).status;
      check(`family B can't open A's other saved file ${i + 1}`, mine === 200 && theirs === 404, `A got ${mine}, B got ${theirs}`);
    }
    const [ownStatus, noteStatus] = await Promise.all([get(notePath, asA, "note status"), get(notePath, asB)]);
    check(
      "family B can't see A's note status",
      ownStatus.status === 200 && noteStatus.status === 404,
      `A got ${ownStatus.status}, B got ${noteStatus.status}`
    );

    // Switched-off features. The body is unreadable on purpose: if a switch were open, the route would
    // stop at the body with 400 or 415, so nothing is made and no credits are spent.
    const shut = ["episode"].map(async (feature) => {
      const { status } = await get(`/api/${feature}`, { ...asA, method: "POST", headers: { "content-type": "text/plain" }, body: "x" });
      return [`${feature} is closed to a real family`, status === 403, `expected 403, got ${status}`];
    });
    shut.push(
      get("/api/elder", asB).then(({ status }) => ["the elder page's answer is closed to a caller", status === 403, `expected 403, got ${status}`])
    );
    // Ask is open to real families. An unreadable body again: it must be refused before any paid call.
    for (const [who, as, expected] of [["family B", asB, 400], ["someone with no session", {}, 401]]) {
      shut.push(
        get("/api/ask", { ...as, method: "POST", headers: { "content-type": "text/plain" }, body: "x" }).then(({ status }) => [
          `Ask refuses an unreadable question from ${who}`,
          status === expected,
          `expected ${expected}, got ${status}`,
        ])
      );
    }
    for (const result of await Promise.all(shut)) check(...result);

    const added = []; // paths to delete afterwards, reminder first
    const goneByB = new Set();
    let member = "";
    let reminder = "";
    let aCall = "";
    let memory = "";
    let streams = [];
    let adding = false;
    let memberPath = "";
    let reminderPath = "";
    let callPath = "";

    /** The things in family A that nothing family B does may change. */
    async function lookAtA() {
      const { status, data } = await get("/api/state", asA, "A's state");
      const lists = [data?.notes, data?.members, data?.reminders, data?.callLogs];
      if (status !== 200 || !lists.every(Array.isArray)) return null;
      return {
        "A's recording note": data.notes.find((n) => n.id === note.id),
        "the test person": data.members.find((m) => m.id === member),
        "the test reminder": data.reminders.find((r) => r.id === reminder),
        "the test call": data.callLogs.find((c) => c.id === aCall),
        "the test memory": data.memories?.find((m) => m.id === memory),
        "A's memories": data.memories,
        "A's call log": data.callLogs,
        "A's reminders": data.reminders,
        "A's people": data.members,
        "A's notes": data.notes,
        "A's family name": data.family?.name,
        state: data,
      };
    }
    const changes = (before, now) =>
      now
        ? Object.keys(before).filter((k) => k !== "state" && JSON.stringify(before[k]) !== JSON.stringify(now[k]))
        : ["A's state can't be read"];

    try {
      // Live updates are judged at the end, after everything that happens in A
      streams = [await listen(a), await listen(b)];
      await until(() => streams.every((s) => s.text.includes("\n\n") || s.closed), 5000);

      // Test person and reminder, so that the writes below can't harm anything real
      adding = true;
      const person = await get(
        "/api/members",
        { ...asA, ...sendJson("POST", { name: `Privacy check ${tag}n`, relation: `${tag}r`, city: `${tag}c`, bio: `${tag}b`, phone, role: "elder", preferredLang: "en-IN" }) },
        "a new person"
      );
      member = person.data?.member?.id ?? "";
      if (member) {
        memberPath = `/api/members/${member}`;
        added.push(memberPath);
        const reply = await get("/api/reminders", { ...asA, ...sendJson("POST", { memberId: member, title: `Privacy check ${tag}t` }) }, "a new reminder");
        reminder = reply.data?.reminder?.id ?? "";
        if (reminder) {
          reminderPath = `/api/reminders/${reminder}`;
          added.unshift(reminderPath);
        }
        const logged = await get("/api/calls", { ...asA, ...sendJson("POST", { memberId: member, outcome: "spoke" }) }, "a new call");
        aCall = logged.data?.callId ?? "";
        if (aCall) {
          callPath = `/api/calls/${aCall}`;
          added.unshift(callPath);
        }
        // A title only: no photo, so nothing is read and nothing costs credits
        const card = new FormData();
        card.append("memberId", member);
        card.append("title", `Privacy check ${tag}m`);
        const made = await get("/api/memory", { ...asA, method: "POST", body: card }, "a new memory");
        memory = made.data?.memories?.find((m) => m.title === `Privacy check ${tag}m`)?.id ?? "";
        if (memory) added.unshift(`/api/memory/${memory}`);
      }

      const before = await lookAtA();
      if (!before || !before["A's recording note"] || (member && !before["the test person"]) || (reminder && !before["the test reminder"]) || (aCall && !before["the test call"]) || (memory && !before["the test memory"])) {
        throw new Stop("A's state doesn't show what is in family A, so a change couldn't be noticed.");
      }
      addSecrets(secrets, before.state, namesOfB, tag);

      const stateB = await get("/api/state", asB, "B's state");
      const listB = await get("/api/reminders", asB, "B's reminders");
      sawB = stateB.status === 200 && stateB.data?.session?.familyId === familyB && listB.status === 200 && Array.isArray(listB.data?.reminders);
      if (memory) check("family B doesn't see A's memory", !stateB.data?.memories?.some((m) => m.id === memory), "it is in B's state");
      check("family B gets its own state and reminders", sawB, `state ${stateB.status}, reminders ${listB.status}, or not family B's`);
      // Counts carry no words to search for, so compare them with the lists beside them
      const { stats, notes, members } = stateB.data ?? {};
      check(
        "family B's counts are its own",
        stats?.totalNotes === notes?.length && stats?.totalMembers === members?.filter((m) => m.id !== meB).length,
        "they don't match B's own notes and people"
      );

      const recapPath = `/api/calls/recap/${recap ?? "privacy-check-no-such-id"}`;
      if (!recap) unproved.push("Retrying or dismissing a recap of A's: it has none, so only a made-up id was tried.");

      // Writes as family B, all aimed at A's ids, safest first. {} changes nothing even if it got through.
      const call = { memberId: member, outcome: "spoke" };
      // No words and no recording: if A's person were let through, this would stop before anything is saved
      const emptyRecap = new FormData();
      emptyRecap.append("memberId", member);
      emptyRecap.append("callId", aCall);
      const extra = { memberId: member, title: `Privacy check ${tag}x`, dueAt: new Date(Date.now() + 86_400_000).toISOString() };
      // No recording in either: if A's card were let through, they would stop before anything is saved or read
      const story = new FormData();
      story.append("memoryId", memory);
      const again = new FormData();
      again.append("memoryId", memory);
      again.append("retry", "1");
      const theirCard = new FormData();
      theirCard.append("memberId", member);
      theirCard.append("title", `Privacy check ${tag}y`);
      const writes = [
        ["retry A's note", note.status === "ready" && noteStatus.status === 404, `${notePath}/retry`, { method: "POST" }, "A's note may be read again, which costs credits"],
        ["edit A's person", member, memberPath, sendJson("PATCH", {}), "nothing: the edit was empty"],
        ["edit A's reminder", reminder, reminderPath, sendJson("PATCH", {}), "nothing: the edit was empty"],
        ["add a reminder for A's person", member, "/api/reminders", sendJson("POST", extra), "family B may now have a reminder named 'Privacy check'"],
        ["make a link for A's person", member, "/api/links", sendJson("POST", { memberId: member }), "a link to the test person, which goes when that person is removed"],
        ["log a call on A's person", member, "/api/calls", sendJson("POST", call), "a call logged against the test person"],
        ["send a recap for A's person", member, "/api/calls/recap", { method: "POST", body: emptyRecap }, "nothing: the recap was empty"],
        ["undo A's call", aCall, callPath, { method: "DELETE" }, "the test call is gone"],
        ...["retry", "dismiss"].map((action) => [
          `${action} ${recap ? "A's recap" : "a made-up recap"}`,
          true,
          `${recapPath}/${action}`,
          { method: "POST" },
          "nothing: a finished or made-up recap stays as it is",
        ]),
        ["add a story to A's memory", memory, "/api/memory-story", { method: "POST", body: story }, "nothing: there was no recording"],
        ["read A's story again", memory, "/api/memory-story", { method: "POST", body: again }, "nothing: there is no recording"],
        ["make a memory for A's person", member, "/api/memory", { method: "POST", body: theirCard }, "family B may now have a card named 'Privacy check'"],
        ["delete A's memory", memory, `/api/memory/${memory}`, { method: "DELETE" }, "the test memory is gone"],
        ["delete A's reminder", reminder, reminderPath, { method: "DELETE" }, "the test reminder is gone"],
        ["delete A's person", member, memberPath, { method: "DELETE" }, "the test person is gone"],
        ["delete A's note", noteStatus.status === 404, notePath, { method: "DELETE" }, "family A's test recording is gone"],
      ];
      // A's own retry and dismiss must work, or a missing route would pass as a refusal
      for (const action of recap ? ["retry", "dismiss"] : []) {
        const { status } = await get(`${recapPath}/${action}`, { ...asA, method: "POST" });
        check(`family A can ${action} its own finished recap`, status === 200, `got ${status}`);
      }
      for (const [what, safe, path, options, damage] of writes) {
        const name = `family B can't ${what}`;
        if (!safe) {
          const why = what.includes("note") ? "the note isn't ready, or its status already leaks, so it isn't put at risk" : "the test person, reminder, call or memory couldn't be added";
          report("SKIP", name, why);
          continue;
        }
        const { status } = await get(path, { ...asB, ...options });
        // The answer alone proves nothing: look at what is in A now
        const now = await lookAtA();
        const changed = changes(before, now);
        if (what.includes("note") && (await get(audio, asA)).status !== 200) changed.push("A's recording");
        if (member && now && !now["the test person"]) goneByB.add(memberPath);
        if (reminder && now && !now["the test reminder"]) goneByB.add(reminderPath);
        if (aCall && now && !now["the test call"]) goneByB.add(callPath);
        if (memory && now && !now["the test memory"]) goneByB.add(`/api/memory/${memory}`);
        check(name, status === 404 && !changed.length, changed.length ? `answered ${status}, but changed or gone: ${changed.join(", ")}` : `expected 404, got ${status}`);
        // Anything but a plain refusal may have written something
        if (changed.length || status < 400 || status >= 500) {
          const found = changed.length ? `changed or gone in family A: ${changed.join(", ")}` : `what may have changed: ${damage}`;
          throw new Stop(`STOPPED after trying to ${what} as family B; ${found}.`);
        }
      }
      finished = true;
    } finally {
      if (adding) await cleanUp(asA, tag, added, goneByB, member, stateA.data);

      const name = "family B's live updates stay silent when A changes";
      const [liveA, liveB] = streams;
      if (!reminder || deadline.aborted) report("SKIP", name, "the test reminder couldn't be added, or the run ended early");
      else {
        await sleep(3000); // time for a late message to arrive
        const sawIt = liveA.text.includes('"reminders"') && liveA.text.includes('"members"');
        const heard = liveB.text.replaceAll(": keepalive\n\n", "");
        const quiet = heard === 'data: {"topic":"connected"}\n\n';
        // Our own time limit closes the streams too, and that proves nothing either way
        if (quiet && deadline.aborted) report("SKIP", name, "the run's time was up before it could be judged");
        else check(name, sawIt && quiet && !liveB.closed, !sawIt ? "A's own stream never saw it, so nothing is proven" : "B's stream didn't open, closed, or heard something");
      }
      for (const stream of streams) {
        stream.stop();
      }
      if (liveB?.res) seenByB(liveB.res, liveB.text);
    }

    // Last, because the site may rightly accept it and tell family B's own phones
    if (finished) {
      member = reminder = "";
      const name = "a call by B for B's own person, carrying A's note and call ids, changes nothing of A's";
      let leftInB = false; // family B's own test call may still be there
      try {
        const phoneId = randomBytes(16).toString("hex");
        const logged = await get("/api/calls", { ...asA, ...sendJson("POST", { memberId: meA, outcome: "spoke", id: phoneId }) }, "a new call");
        aCall = logged.data?.callId ?? "";
        if (!aCall) report("SKIP", name, "a second test call couldn't be logged in A");
        else {
          console.log(
            aCall === phoneId
              ? "NOTE  this site takes call ids made on the phone, so family B sends the id of A's call."
              : "NOTE  this site makes its own call ids. B sends A's id all the same, and the site should ignore it."
          );
          const before = await lookAtA();
          // A different outcome from A's, so that writing over A's call would show
          const body = { memberId: meB, outcome: "no_answer", noteId: note.id, id: aCall };
          leftInB = true;
          const { status, data } = await get("/api/calls", { ...asB, ...sendJson("POST", body) });
          const changed = new Set(before ? changes(before, await lookAtA()) : ["A's state can't be read"]);
          if (status >= 400 && status < 500) leftInB = false; // refused, so there is none
          if (data?.callId === aCall) changed.add("B was given A's call id");
          if (data?.callId) {
            const removed = await get(`/api/calls/${data.callId}`, { ...asB, method: "DELETE" }); // leave B as it was
            if (removed.status === 200 || data.callId === aCall) leftInB = false;
            for (const what of before ? changes(before, await lookAtA()) : []) changed.add(what);
          }
          check(name, status < 500 && !changed.size, changed.size ? [...changed].join(", ") : `got ${status}`);
        }
      } finally {
        if (leftInB) console.log("NOTE  family B's own test call may be left behind. Look in family B's calls.");
        // Whatever became of the reply, no new call for A's own person may stay
        const signal = AbortSignal.timeout(3000);
        const had = new Set(stateA.data.callLogs.map((c) => c.id));
        const extra = async () => {
          const { data } = await get("/api/state", { ...asA, signal });
          return data?.callLogs?.filter((c) => c.memberId === meA && !had.has(c.id));
        };
        const sweep = async () => {
          for (const c of (await extra()) ?? []) await get(`/api/calls/${c.id}`, { ...asA, method: "DELETE", signal });
          return extra();
        };
        const left = await sweep().catch(() => undefined);
        if (left?.length !== 0) report("FAIL", "the second test call is removed from family A", "could not confirm it. Look in family A's calls");
      }

      // Once more, in case a reply only goes wrong later
      const [state, sound] = await Promise.all([get("/api/state", asB, "B's state"), get(audio, asB)]);
      check(
        "family B still can't reach A at the end",
        state.status === 200 && state.data?.session?.familyId === familyB && sound.status === 404,
        `B's state ${state.status}, A's audio ${sound.status}`
      );
    }
  } finally {
    check("no reply signs family B in as someone else", !otherSession, "a reply set a session cookie that isn't B's own");
    const name = "nothing of A's is in any reply to family B";
    const extras = [["test items", tag], ["test phone number", phone.replace(/\D/g, "")], ["private link", tokenA]];
    const leaked = leakedKinds(secrets, shownToB, extras);
    const missing = ["ids", "note words", "file names"].filter((kind) => !secrets.kinds[kind]);
    const counted = Object.entries(secrets.kinds).map(([kind, set]) => `${set.size} ${kind}`).join(", ");
    if (leaked.length) report("FAIL", name, `found A's ${leaked.join(", ")}. If both test families really share such a value, change one`);
    else if (!sawB) report("SKIP", name, "B's state was never read properly");
    else if (missing.length) report("SKIP", name, `family A has no ${missing.join(" or ")} to compare`);
    else report("PASS", `${name} (compared ${counted}; skipped ${secrets.skipped.size} settings, dates, common words and shared names)`);
  }
}

try {
  await run();
  check("private replies say private, no-store, and no cache may share any reply", privateSeen > 0 && !uncached.size, [...uncached].join(", "));
} catch (err) {
  // Only our own messages are printed: any other error could quote what it was given
  const why = err instanceof Stop ? err.message : `The check broke (${err?.name ?? "unknown error"}).`;
  console.log(interrupted.signal.aborted ? "Stopped by Ctrl+C." : why);
  if (results.PASS + results.FAIL + results.SKIP === 0) process.exitCode = 2;
  else report("SKIP", "the remaining checks", "the run ended early");
}

if (results.PASS + results.FAIL + results.SKIP) {
  console.log(`
Not checked:
${[
  "Two real phones. Do this before real families come in, and include opening both links on one phone.",
  "Whether the live site runs this same version of the code.",
  ...unproved,
  "Saving a recap, a new note, speech or a translation: each costs Sarvam credits.",
  "A recap sent with A's call id: the app puts it on B's own call by design, and it costs credits.",
  "Uploads, elder links, starting a family, renaming your own, and the public status page.",
  "A few words from the middle of a note, or a date, shown to the other family.",
  "Wrong totals, such as calls this week.",
  "A live update that reaches the other family more than 3 seconds late.",
  "Whether someone's existing link was reset.",
  "Whether the host's logs keep private links.",
  "AI speech the app made for family A.",
].map((line) => `- ${line}`).join("\n")}
`);
  const tally = `${results.PASS} passed, ${results.FAIL} failed, ${results.SKIP} skipped`;
  if (results.FAIL) console.log(`FAILED: ${tally}.${results.SKIP ? " The test is also not complete." : ""}`);
  else if (results.SKIP) console.log(`NOT COMPLETE: ${tally}.`);
  else console.log(`ALL PASSED: ${tally}.`);
  process.exitCode = results.FAIL ? 1 : results.SKIP ? 2 : 0;
} else {
  console.log("Nothing was checked.");
}
process.stdin.destroy(); // or a hidden prompt can keep the script open
