import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import {
  chatCompletionJson,
  synthesizeSpeechDetailed,
  transcribeAudio,
  translateText,
} from "./sarvam";
import { GET as statusRoute } from "../app/api/status/route";

const KEY = "test-key-123456";
const API = "https://api.sarvam.ai";
const JOBS = `${API}/speech-to-text/job/v1`;
const UPLOAD = "https://store.example/in.webm?sig=SECRET-UP";
const DOWNLOAD = "https://store.example/0.json?sig=SECRET-DOWN";

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: any;
  signal?: AbortSignal | null;
}

type Handler = (call: Call) => Response | Promise<Response>;

let calls: Call[] = [];
let warnings: string[] = [];
const realFetch = globalThis.fetch;

function fake(handler: Handler) {
  globalThis.fetch = (async (url: string | URL | Request, init: RequestInit = {}) => {
    const body = typeof init.body === "string" ? JSON.parse(init.body) : init.body;
    const call: Call = {
      url: String(url),
      method: init.method ?? "GET",
      headers: (init.headers ?? {}) as Record<string, string>,
      body,
      signal: init.signal,
    };
    calls.push(call);
    return handler(call);
  }) as typeof fetch;
}

beforeEach(() => {
  calls = [];
  warnings = [];
  mock.method(console, "warn", (...args: unknown[]) => warnings.push(args.join(" ")));
  process.env.SARVAM_API_KEY = KEY;
  delete process.env.SARVAM_STT_MODEL;
  delete process.env.SARVAM_TRANSLATE_MODEL;
  delete process.env.SARVAM_CHAT_MODEL;
  delete process.env.SARVAM_TTS_MODEL;
});

afterEach(() => {
  globalThis.fetch = realFetch;
  mock.timers.reset();
  mock.restoreAll();
});

const tooLong = () =>
  new Response(
    JSON.stringify({ error: { message: "Audio duration exceeds the maximum limit of 30 seconds." } }),
    { status: 400 }
  );

/** A whole batch service. `override` answers first, when it returns something. */
function batch(override: (call: Call) => Response | undefined | Promise<Response> = () => undefined) {
  let polls = 0;
  fake((call) => {
    const special = override(call);
    if (special) return special;
    const { url } = call;
    if (url === `${API}/speech-to-text`) return tooLong();
    if (url === JOBS) return Response.json({ job_id: "j1", job_state: "Accepted" }, { status: 202 });
    if (url === `${JOBS}/upload-files`)
      return Response.json({ upload_urls: { "in.webm": { file_url: UPLOAD } } });
    if (url === UPLOAD) return new Response(null, { status: 201 });
    if (url === `${JOBS}/j1/start`) return Response.json({ job_state: "Pending" });
    if (url === `${JOBS}/j1/status`)
      return Response.json(
        ++polls < 3
          ? { job_state: "Running" }
          : {
              job_state: "Completed",
              job_details: [{ state: "Success", outputs: [{ file_name: "0.json" }] }],
            }
      );
    if (url === `${JOBS}/download-files`)
      return Response.json({ download_urls: { "0.json": { file_url: DOWNLOAD } } });
    if (url === DOWNLOAD)
      return Response.json({ transcript: " first part. second part. ", language_code: "kn-IN" });
    throw new Error(`unexpected ${url}`);
  });
}

/** Runs a promise to its end without waiting for real 5-second polls. */
async function fastForward<T>(start: () => Promise<T>): Promise<T> {
  mock.timers.enable({ apis: ["setTimeout", "Date"] });
  let done = false;
  const result = start().finally(() => (done = true));
  result.catch(() => {});
  while (!done) {
    await new Promise((r) => setImmediate(r));
    mock.timers.tick(1000);
  }
  return result;
}

const audio = () => new Blob(["sound"], { type: "audio/webm" });
const longNote = () => fastForward(() => transcribeAudio(audio(), "in.webm", "kn-IN", "codemix"));

test("short note uses one request", async () => {
  fake(() => Response.json({ transcript: " hello ", language_code: "en-IN" }));
  assert.deepEqual(await transcribeAudio(audio(), "in.webm"), {
    transcript: "hello",
    languageCode: "en-IN",
  });
  assert.equal(calls.length, 1);
});

test("another 400 does not start a batch job", async () => {
  fake(() => new Response("bad audio", { status: 400 }));
  await assert.rejects(transcribeAudio(audio(), "in.webm"), /400.*bad audio/);
  assert.equal(calls.length, 1);
});

test("31 second error switches to batch and returns the full words", async () => {
  process.env.SARVAM_STT_MODEL = "saaras:v3";
  batch();
  assert.deepEqual(await longNote(), {
    transcript: "first part. second part.",
    languageCode: "kn-IN",
  });
  assert.deepEqual(calls[1].body, {
    job_parameters: { model: "saaras:v3", language_code: "kn-IN", mode: "codemix" },
  });
  assert.deepEqual(calls[2].body, { job_id: "j1", files: ["in.webm"] });
  const put = calls.find((c) => c.url === UPLOAD)!;
  assert.equal(put.method, "PUT");
  assert.equal(put.headers["x-ms-blob-type"], "BlockBlob");
  assert.equal(put.headers["Content-Type"], "audio/webm");
  for (const c of calls) {
    assert.ok(c.signal, `no timeout on ${c.url}`);
    assert.equal(c.headers["api-subscription-key"], c.url.startsWith(API) ? KEY : undefined);
  }
});

test("batch job fails: throws", async () => {
  batch((c) =>
    c.url === `${JOBS}/j1/status`
      ? Response.json({ job_state: "Failed", error_message: `cannot read ${UPLOAD}` })
      : undefined
  );
  await assert.rejects(longNote(), (err: Error) => {
    assert.match(err.message, /batch.*failed.*cannot read/i);
    assert.doesNotMatch(err.message, /SECRET|test-key/);
    return true;
  });
});

test("batch job completes but the file failed: throws", async () => {
  batch((c) =>
    c.url === `${JOBS}/j1/status`
      ? Response.json({
          job_state: "Completed",
          job_details: [{ state: "API Error", outputs: [], error_message: "bad codec" }],
        })
      : undefined
  );
  await assert.rejects(longNote(), /bad codec/);
});

test("a long note gives up after 3 minutes, counting the first request", async () => {
  batch((c) => {
    if (c.url === `${API}/speech-to-text`) mock.timers.tick(25_000);
    return c.url === `${JOBS}/j1/status` ? Response.json({ job_state: "Running" }) : undefined;
  });
  await assert.rejects(longNote(), /took too long/);
  assert.ok(Date.now() >= 180_000 && Date.now() <= 182_000, `gave up after ${Date.now()} ms`);
});

test("a partly completed job is finished", async () => {
  batch((c) =>
    c.url === `${JOBS}/j1/status`
      ? Response.json({
          job_state: "PartiallyCompleted",
          job_details: [{ state: "Success", outputs: [{ file_name: "0.json" }] }],
        })
      : undefined
  );
  assert.equal((await longNote()).languageCode, "kn-IN");
});

test("a 4xx on the status check fails at once", async () => {
  batch((c) =>
    c.url === `${JOBS}/j1/status` ? new Response("no", { status: 403 }) : undefined
  );
  await assert.rejects(longNote(), /status failed \(403\)/);
  assert.equal(calls.filter((c) => c.url.endsWith("/status")).length, 1);
});

test("a batch result with no language uses the caller's language", async () => {
  batch((c) =>
    c.url === DOWNLOAD ? Response.json({ transcript: "words", language_code: null }) : undefined
  );
  assert.equal((await longNote()).languageCode, "kn-IN");
});

test("a passing status error is polled again", async () => {
  let n = 0;
  batch((c) => {
    if (c.url !== `${JOBS}/j1/status`) return undefined;
    n++;
    if (n === 1) return new Response("busy", { status: 503 });
    if (n === 2) return Promise.reject(new TypeError("fetch failed"));
    return undefined;
  });
  assert.equal((await longNote()).languageCode, "kn-IN");
});

test("a link that is not https is refused", async () => {
  batch((c) =>
    c.url === `${JOBS}/upload-files`
      ? Response.json({ upload_urls: { "in.webm": { file_url: "http://store.example/x?sig=SECRET" } } })
      : undefined
  );
  await assert.rejects(longNote(), (err: Error) => !err.message.includes("SECRET"));
  assert.ok(calls.every((c) => !c.url.startsWith("http://")));
});

test("a storage failure does not repeat the signed link", async () => {
  for (const failure of [
    () => new Response(`Signature did not match: ${UPLOAD}`, { status: 403 }),
    () => Promise.reject(new TypeError(`fetch failed for ${UPLOAD}`)),
  ]) {
    mock.timers.reset();
    batch((c) => (c.url === UPLOAD ? failure() : undefined));
    await assert.rejects(longNote(), (err: Error) => {
      assert.doesNotMatch(`${err.message} ${String(err.cause)}`, /SECRET/);
      return true;
    });
  }
});

test("v4 timeout falls back to v3 and reports bulbul:v3", async () => {
  fake((c) => {
    if (c.body.model === "bulbul:v3") return Response.json({ audios: ["QUJD"] });
    return Promise.reject(new DOMException("timed out", "TimeoutError"));
  });
  const spoken = await synthesizeSpeechDetailed("namaste", "hi-IN");
  assert.equal(spoken.audio, "QUJD");
  assert.equal(spoken.model, "bulbul:v3");
  assert.equal(spoken.speaker, calls[1].body.speaker);
  for (const c of calls) {
    assert.equal(c.body.language_code, "hi-IN");
    assert.equal(c.body.target_language_code, undefined);
  }
});

test("empty translation throws", async () => {
  fake(() => Response.json({ translated_text: "  " }));
  await assert.rejects(translateText("hello", "en-IN", "hi-IN"), /no translated text/);
});

test("a network error on the first translate model tries the backup", async () => {
  fake((c) => {
    if (c.body.model === "sarvam-translate:v1") return Response.json({ translated_text: "नमस्ते" });
    return Promise.reject(new TypeError("fetch failed"));
  });
  assert.equal(await translateText("hello", "en-IN", "hi-IN"), "नमस्ते");
});

const answer = (content: string | null) => Response.json({ choices: [{ message: { content } }] });

test("the conversations model is asked first, and sarvam-105b is the backup", async () => {
  fake((c) => answer(c.body.model === "sarvam-105b-conversations" ? null : '{"ok":true}'));
  assert.deepEqual(await chatCompletionJson("s", "u"), { ok: true });
  assert.deepEqual(calls.map((c) => c.body.model), ["sarvam-105b-conversations", "sarvam-105b"]);
  assert.match(warnings.join(), /sarvam-105b-conversations failed \(empty answer\)/);
});

test("SARVAM_CHAT_MODEL goes first, and the backup is always the other one", async () => {
  for (const [first, backup] of [
    ["sarvam-105b", "sarvam-105b-conversations"],
    ["sarvam-105b-conversations", "sarvam-105b"],
    ["", "sarvam-105b"], // an empty line in .env.local is no choice
  ]) {
    calls = [];
    process.env.SARVAM_CHAT_MODEL = first;
    fake(() => answer(null));
    await assert.rejects(chatCompletionJson("s", "u"));
    assert.deepEqual(calls.map((c) => c.body.model), [first || "sarvam-105b-conversations", backup]);
    const status = await (await statusRoute()).json();
    assert.equal(status.models.chat, calls[0].body.model);
  }
});

test("only sarvam-105b is asked not to reason: the other one never does", async () => {
  fake(() => answer(null));
  await assert.rejects(chatCompletionJson("s", "u"));
  assert.ok(!("reasoning_effort" in calls[0].body));
  assert.equal(calls[1].body.reasoning_effort, "none");
  assert.equal(calls[1].body.max_tokens, 1800);
});

test("a timeout, a network error or broken JSON on the first model uses the backup", async () => {
  for (const failure of [
    () => Promise.reject(new DOMException("timed out", "TimeoutError")),
    () => Promise.reject(new TypeError("fetch failed")),
    () => answer("{not json"),
    () => new Response("<html>", { status: 200 }),
  ]) {
    fake((c) => (c.body.model === "sarvam-105b-conversations" ? failure() : answer('{"ok":true}')));
    assert.deepEqual(await chatCompletionJson("s", "u"), { ok: true });
  }
});

/** Every piece comes back as it was sent, so the joined result shows what was covered. */
const echo = () => fake((c) => Response.json({ translated_text: c.body.input }));
const sent = () => calls.map((c) => c.body.input as string);
const squash = (value: string) => value.replace(/\s+/g, "");

test("a short text makes one request", async () => {
  echo();
  await translateText("a".repeat(1000), "en-IN", "hi-IN");
  assert.equal(calls.length, 1);
});

test("a long note is translated in full and in order", async () => {
  echo();
  const lines = Array.from({ length: 80 }, (_, i) => `यह वाक्य संख्या ${i} है और ठीक है।`);
  const note = `${lines.join(" ")}\nAnd one more thing. Ajji fell yesterday.`;
  assert.ok(note.length > 1900);
  const out = await translateText(note, "hi-IN", "kn-IN");
  assert.equal(out.replace(/\s+/g, " "), note.replace(/\s+/g, " "));
  assert.ok(out.includes("\nAnd one more thing."));
  assert.ok(sent().at(-1)!.endsWith("Ajji fell yesterday."));
  for (const piece of sent()) assert.ok(piece.length <= 1000, `${piece.length} characters`);
  for (const piece of sent().slice(0, -1)) assert.match(piece, /[।.]$/);
});

test("one failed piece throws", async () => {
  fake((c) =>
    c.body.input.includes("LAST")
      ? new Response("no", { status: 500 })
      : Response.json({ translated_text: "ok" })
  );
  await assert.rejects(
    translateText(`${"word ".repeat(500)}LAST`, "en-IN", "hi-IN"),
    /Translate failed \(500\)/
  );
});

test("text with no spaces is covered without cutting a character", async () => {
  for (const text of ["क्षि".repeat(700), `a${"😀".repeat(1200)}`, "x".repeat(2500)]) {
    calls = [];
    echo();
    assert.equal(squash(await translateText(text, "hi-IN", "en-IN")), text);
    for (const piece of sent()) {
      assert.ok(piece.length <= 1000);
      assert.doesNotMatch(piece, /\p{Surrogate}/u);
      assert.doesNotMatch(piece, /^\p{M}|\u094D$/u);
    }
  }
});

test("a very slow long translation gives up instead of running on", async () => {
  mock.timers.enable({ apis: ["Date"] });
  fake((c) => {
    mock.timers.tick(14_000);
    return Response.json({ translated_text: c.body.input });
  });
  await assert.rejects(translateText("word ".repeat(2000), "en-IN", "hi-IN"), /took too long/);
  assert.equal(calls.length, 4);
});

test("a failed first model is warned about without any words, key or link", async () => {
  const body = () =>
    new Response(
      JSON.stringify({
        error: { code: "invalid_request_error", message: `secret words ${KEY} ${UPLOAD}` },
      }),
      { status: 400 }
    );
  fake((c) => (c.body.model === "sarvam-105b-conversations" ? body() : answer('{"ok":true}')));
  await chatCompletionJson("s", "secret words");
  fake((c) => (c.body.model === "sarvam-105b-conversations" ? answer("secret words {") : answer('{"ok":true}')));
  await chatCompletionJson("s", "u");
  fake((c) => (c.body.model === "mayura:v1" ? body() : Response.json({ translated_text: "ok" })));
  await translateText("secret words", "en-IN", "hi-IN");
  fake((c) => (c.body.model === "bulbul:v3" ? Response.json({ audios: ["QQ=="] }) : body()));
  await synthesizeSpeechDetailed("secret words", "hi-IN");

  assert.equal(warnings.length, 4);
  assert.match(warnings[0], /sarvam-105b-conversations.*400 invalid_request_error/);
  assert.match(warnings[1], /sarvam-105b-conversations.*SyntaxError/);
  assert.match(warnings[2], /mayura:v1.*400 invalid_request_error/);
  assert.match(warnings[3], /bulbul:v4-flash.*400 invalid_request_error/);
  assert.doesNotMatch(warnings.join(), /secret|test-key|https/i);
});

// The shape in docs.sarvam.ai/api-reference/doc-ai/job/results
test("the writing on a photo is found where Sarvam puts it, in reading order", async () => {
  const { writingIn } = await import("./sarvam");
  const blocks = [
    { block_id: "p1-b2", text: "<table><tr><td>Rice</td><td>2 cups</td></tr></table>", reading_order: 2 },
    { block_id: "p1-b1", text: "Ajji's dosa", layout_tag: "section-title", reading_order: 1 },
  ];
  assert.equal(writingIn({ documents: [{ pages: [{ blocks }] }] }), "Ajji's dosa\nRice 2 cups");
  assert.equal(writingIn({ documents: [{ pages: [{ blocks: [] }] }] }), "");
  assert.equal(writingIn({}), "");
});
