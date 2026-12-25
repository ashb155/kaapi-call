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
// Family A needs one test note with a recording already. It costs no Sarvam credits.
// Exit code: 0 all passed, 1 something failed, 2 not run or not complete.
// Needs Node 22 or newer. No packages. It never prints a link, password, cookie, name, number or note.

import { randomBytes, randomInt } from "node:crypto";
import { createInterface } from "node:readline";
import { Writable } from "node:stream";

const REQUEST_MS = 8000;
// Kinship words that two test families could easily both use as a name
const COMMON = new Set("amma appa ajji ajja mom mum dad papa mummy anna akka nani nana dadi dada paati thatha grandma grandpa family test".split(" "));

/** Ends the run with a fixed message. Nothing from the site or the user goes into one. */
class Stop extends Error {}

const results = { PASS: 0, FAIL: 0, SKIP: 0 };
const uncached = new Set(); // names of private replies that could be cached
let privateSeen = 0;

function report(result, name, why = "") {
  results[result]++;
  console.log(`${result}  ${name}${why && ` (${why})`}`);
}
const check = (name, ok, why) => report(ok ? "PASS" : "FAIL", name, ok ? "" : why);

let origin = "";
let deadline; // for the whole run, started once any typing is done

async function request(path, { cookies = [], method = "GET", headers = {}, body, signal } = {}) {
  const jar = cookies.filter(Boolean).join("; ");
  try {
    return await fetch(origin + path, {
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
}

/** A request whose reply is read at once. `label` marks a reply that holds private data. */
async function get(path, options = {}, label) {
  const res = await request(path, options);
  const text = await res.text().catch(() => "");
  if (label && res.ok) cacheCheck(label, res);
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {}
  return { status: res.status, headers: res.headers, size: text.length, data };
}

function cacheCheck(label, res) {
  privateSeen++;
  if (!(res.headers.get("cache-control") ?? "").startsWith("private, no-store")) uncached.add(label);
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
  await res.arrayBuffer();
  const to = res.headers.get("location") ?? "";
  if (to.startsWith("/unlock")) throw new Stop("The site asks for its password. Set SITE_PASSWORD.");
  if (to === "/elder") throw new Stop(`Family ${which}'s link is an elder's. Use a caller's link.`);
  const session = cookieFrom(res, "kc_session");
  if (res.status !== 303 || !session) throw new Stop(`Family ${which}'s link didn't open. Check it, or reset it.`);
  return session;
}

/** Every string in a reply, with the key it sits under. */
function* strings(value, key = "", parent = "") {
  if (typeof value === "string") yield [key, value, parent];
  else if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) yield* strings(v, Array.isArray(value) ? key : k, key);
  }
}

const KINDS = {
  ids: ["id", "memberId", "familyId", "linkedNoteId", "nudgeId"],
  names: ["name"],
  "phone numbers": ["phone"],
  "note words": ["originalTranscript", "englishSummary", "bio", "title", "note"],
};

/** What must never turn up for family B, taken from family A's state. */
function secretsOf(state) {
  const found = Object.fromEntries([...Object.keys(KINDS), "file names"].map((kind) => [kind, new Set()]));
  for (const [key, raw, parent] of strings(state)) {
    const value = raw.trim();
    if (value.startsWith("/api/media/")) found["file names"].add(value.split("/").at(-1));
    const kind = parent === "translations" ? "note words" : Object.keys(KINDS).find((k) => KINDS[k].includes(key));
    if (!kind) continue;
    const shortest = kind === "names" ? 3 : 6;
    if (value.length >= shortest && !COMMON.has(value.toLowerCase())) found[kind].add(value);
  }
  return found;
}

/** Opens a live stream and keeps what it sends. */
async function listen(cookies) {
  const stop = new AbortController();
  const res = await request("/api/events", { cookies, signal: AbortSignal.any([stop.signal, deadline]) });
  const heard = { status: res.status, text: "", closed: false, stop: () => stop.abort() };
  if (res.status !== 200) return heard;
  cacheCheck("live updates", res);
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
const messages = (stream) => stream.text.split("\n").filter((line) => line.startsWith("data:"));

async function run() {
  origin = siteOrigin(process.argv.slice(2));
  console.log(`Privacy check for ${origin}
Use two made-up test families, never real ones. It briefly adds a test person and reminder
to family A and removes them, and tries (expecting to fail) to change A's things as family B.
`);
  const password = (process.env.SITE_PASSWORD ?? (await hidden("Site password, or Enter if none"))).trim();
  const tokenA = tokenFrom(process.env.FAMILY_A_LINK || (await hidden("Family A link")), "A");
  const tokenB = tokenFrom(process.env.FAMILY_B_LINK || (await hidden("Family B link")), "B");

  deadline = AbortSignal.timeout(50_000);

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
  const asB = { cookies: b };

  // Is it safe to run?
  const stateA = await get("/api/state", asA, "A's state");
  const firstB = await get("/api/state", asB, "B's state");
  for (const [which, reply] of [["A", stateA], ["B", firstB]]) {
    const session = reply.data?.session;
    if (reply.status !== 200 || !session?.familyId) throw new Stop(`Could not read family ${which}'s state.`);
    if (session.kind !== "real") throw new Stop(`Family ${which}'s link opens the sample. Use a made-up test family.`);
  }
  if (stateA.data.session.familyId === firstB.data.session.familyId) {
    throw new Stop("Both links open the same family.");
  }
  const withAudio = (stateA.data.notes ?? []).filter((n) => n.audioUrl?.startsWith("/api/media/"));
  const note = withAudio.find((n) => n.status === "ready") ?? withAudio[0];
  if (!note) throw new Stop("Send one short test note from family A first.");
  const audio = note.audioUrl;
  const notePath = `/api/voice-note/${note.id}`;

  // No session
  const nobody = "/api/reminders/privacy-check-no-such-id";
  for (const [who, cookies] of [["no cookie", []], ["only the site password", [site]]]) {
    for (const [what, path, method] of [["state", "/api/state"], ["A's audio link", audio], ["a write", nobody, "DELETE"]]) {
      const { status } = await get(path, { cookies, method });
      check(`${who}: ${what} is refused`, status === 401, `expected 401, got ${status}`);
    }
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
  const ownPart = await get(audio, { ...asA, headers: { range: "bytes=0-9" } }, "part of A's audio");
  check("family A can play part of it", ownPart.status === 206, `got ${ownPart.status}`);
  for (const [what, headers] of [["recording", {}], ["recording, in parts", { range: "bytes=0-9" }]]) {
    const { status } = await get(audio, { ...asB, headers });
    check(`family B can't open A's ${what}`, status === 404, `expected 404, got ${status}`);
  }
  const others = [...new Set([...strings(stateA.data)].map(([, v]) => v).filter((v) => v.startsWith("/api/media/") && v !== audio))].slice(0, 5);
  if (!others.length) console.log("      (family A's state lists no other saved files)");
  for (const [i, url] of others.entries()) {
    const mine = (await get(url, asA, "A's other files")).status;
    const theirs = (await get(url, asB)).status;
    check(`family B can't open A's other saved file ${i + 1}`, mine === 200 && theirs === 404, `A got ${mine}, B got ${theirs}`);
  }
  const ownStatus = await get(notePath, asA, "note status");
  const noteStatus = await get(notePath, asB);
  check(
    "family B can't see A's note status",
    ownStatus.status === 200 && noteStatus.status === 404,
    `A got ${ownStatus.status}, B got ${noteStatus.status}`
  );

  // Switched-off features. The body is unreadable on purpose: if a switch were open, the route would
  // stop at the body with 400 or 415, so nothing is made and no credits are spent.
  for (const feature of ["episode", "memory", "memory-story", "ask"]) {
    const { status } = await get(`/api/${feature}`, { ...asA, method: "POST", headers: { "content-type": "text/plain" }, body: "x" });
    check(`${feature} is closed to a real family`, status === 403, `expected 403, got ${status}`);
  }

  const marker = `Privacy check ${randomBytes(4).toString("hex")}`;
  let streams = [];
  let member = "";
  let reminder = "";
  const added = []; // paths to delete afterwards, newest first

  async function addReminder(memberId) {
    const reply = await get("/api/reminders", { ...asA, ...sendJson("POST", { memberId, title: marker }) }, "a new reminder");
    const id = reply.data?.reminder?.id;
    if (id) added.unshift(`/api/reminders/${id}`);
    return id;
  }

  try {
    // Live updates
    streams = [await listen(a), await listen(b)];
    const [liveA, liveB] = streams;
    const open = await until(() => streams.every((s) => messages(s).length > 0), 5000);
    const quiet = messages(liveB).length;
    const passing = await addReminder(stateA.data.session.memberId);
    const removed = passing && (await get(`/api/reminders/${passing}`, { ...asA, method: "DELETE" })).status === 200;
    const sawIt = await until(() => messages(liveA).some((line) => line.includes('"reminders"')), 5000);
    await sleep(1500); // time for a leaked message to arrive
    const silent = messages(liveB).length === quiet && !liveB.closed;
    check(
      "family B's live updates stay silent when A changes",
      open && removed && sawIt && silent,
      !open ? "a stream didn't open" : !removed ? "the test change in A failed" : !sawIt ? "A's own stream never saw it, so nothing is proven" : "B's stream heard something or closed"
    );

    // Test person and reminder, so that the writes below can't harm anything real
    const phone = `+999 ${randomInt(1e8, 1e9)}`;
    const person = await get("/api/members", { ...asA, ...sendJson("POST", { name: marker, phone, role: "elder", preferredLang: "en-IN" }) }, "a new person");
    member = person.data?.member?.id ?? "";
    if (member) added.push(`/api/members/${member}`);
    reminder = member ? ((await addReminder(member)) ?? "") : "";

    // What family B is shown
    const fullA = await get("/api/state", asA, "A's state");
    const stateB = await get("/api/state", asB, "B's state");
    const listB = await get("/api/reminders", asB, "B's reminders");
    const secrets = secretsOf(fullA.data);
    secrets.ids.add(stateA.data.session.familyId);
    const shown = [...strings([stateB.data, listB.data])].map(([, v]) => v).join("\n");
    const counted = Object.entries(secrets).map(([kind, set]) => `${set.size} ${kind}`).join(", ");
    const leaked = Object.keys(secrets).filter((kind) => [...secrets[kind]].some((v) => shown.includes(v)));
    if (shown.includes(tokenA)) leaked.push("A's link");
    const empty = Object.keys(secrets).filter((kind) => !secrets[kind].size);
    const name = "family B's state holds nothing of A's";
    if (fullA.status !== 200 || stateB.status !== 200 || listB.status !== 200) report("FAIL", name, "a state couldn't be read");
    else if (leaked.length) report("FAIL", name, `found A's ${leaked.join(", ")}. If both test families use the same made-up name, change one`);
    else if (empty.length) report("SKIP", name, `family A has no ${empty.join(" or ")} to compare`);
    else report("PASS", `${name} (compared ${counted})`);

    // Writes as family B, all aimed at A's ids, safest first. {} changes nothing even if it got through.
    const writes = [
      ["retry A's note", note.status === "ready" && noteStatus.status === 404, `${notePath}/retry`, { method: "POST" }, "A's note may be read again, which costs credits"],
      ["edit A's person", member, `/api/members/${member}`, sendJson("PATCH", {}), "nothing: the edit was empty"],
      ["edit A's reminder", reminder, `/api/reminders/${reminder}`, sendJson("PATCH", {}), "nothing: the edit was empty"],
      ["make a link for A's person", member, "/api/links", sendJson("POST", { memberId: member }), "a link to the test person, which goes when that person is removed"],
      ["log a call on A's person", member, "/api/calls", sendJson("POST", { memberId: member, called: true }), "a call logged against the test person"],
      ["delete A's reminder", reminder, `/api/reminders/${reminder}`, { method: "DELETE" }, "the test reminder is gone"],
      ["delete A's person", member, `/api/members/${member}`, { method: "DELETE" }, "the test person is gone"],
      ["delete A's note", noteStatus.status === 404, notePath, { method: "DELETE" }, "family A's test recording is gone"],
    ];
    for (const [what, safe, path, options, damage] of writes) {
      const name = `family B can't ${what}`;
      if (!safe) {
        const why = what.includes("note") ? "the note isn't ready, or its status already leaks, so it isn't put at risk" : "the test person or reminder couldn't be added";
        report("SKIP", name, why);
        continue;
      }
      const { status } = await get(path, { ...asB, ...options });
      check(name, status === 404, `expected 404, got ${status}`);
      // Anything but a refusal may have written something
      if (status < 400 || status >= 500) {
        throw new Stop(`STOPPED: family B was able to ${what}, or the site broke trying. What may have changed: ${damage}.`);
      }
    }
  } finally {
    for (const stream of streams) stream.stop();
    let left = false;
    for (const path of added) {
      const signal = AbortSignal.timeout(REQUEST_MS); // even when the run's time is up
      const status = await get(path, { ...asA, method: "DELETE", signal }).then((r) => r.status, () => 0);
      if (status !== 200 && status !== 404) left = true; // 404: already gone
    }
    if (left) report("FAIL", "test items removed from family A", "remove the person or reminder whose name starts 'Privacy check'");
  }
}

try {
  await run();
  check("private replies say Cache-Control: private, no-store", privateSeen > 0 && !uncached.size, [...uncached].join(", "));
} catch (err) {
  // Only our own messages are printed: any other error could quote what it was given
  console.log(err instanceof Stop ? err.message : `The check broke (${err?.name ?? "unknown error"}).`);
  if (results.PASS + results.FAIL + results.SKIP === 0) process.exitCode = 2;
  else report("SKIP", "the remaining checks", "the run ended early");
}

if (results.PASS + results.FAIL + results.SKIP) {
  console.log(`
This can't check: the same steps on two real phones, or whether the host's logs keep private links.
It also can't find AI speech saved for family A unless A's state lists it.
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
