import path from "node:path";
import { pathToFileURL } from "node:url";
import "next/dist/server/node-environment-baseline"; // before next/server, as Next's own server does
import { workAsyncStorage } from "next/dist/server/app-render/work-async-storage.external";
import { NextRequest } from "next/server";

export const API = path.join(__dirname, "..", "app", "api");
type Handler = (req: NextRequest, context: never) => Response | Promise<Response>;
type Route = Record<string, Handler>;

export const load = async (file: string): Promise<Route> => {
  const loaded = await import(pathToFileURL(file).href);
  return loaded.default && !loaded.GET && !loaded.POST ? loaded.default : loaded;
};

interface CallOptions {
  method?: string;
  cookie?: string;
  json?: unknown;
  raw?: string | ReadableStream; // sent as it is
  form?: Record<string, string | Blob>;
  params?: Record<string, string>;
  headers?: Record<string, string>;
}

/** Runs a route handler as Next would. after() needs Next's own request scope, so that part is faked. */
export async function call(route: string, options: CallOptions = {}): Promise<Response> {
  const { cookie, json, form, params = {} } = options;
  const method = options.method ?? (json || form || options.raw !== undefined ? "POST" : "GET");
  const headers = new Headers(options.headers);
  if (cookie) headers.set("cookie", `kc_session=${cookie}`);
  let body: BodyInit | undefined;
  if (json) {
    body = JSON.stringify(json);
    if (!headers.has("content-type")) headers.set("content-type", "application/json");
  }
  if (options.raw !== undefined) body = options.raw;
  if (form) {
    const fd = new FormData();
    for (const [k, v] of Object.entries(form)) {
      if (v instanceof Blob) fd.append(k, v, "clip.webm");
      else fd.append(k, v);
    }
    body = fd;
  }
  const file = path.join(API, "..", route, "route.ts");
  const handler = (await load(file))[method];
  const req = new NextRequest(`http://internal.test/${route}`, { method, headers, body, duplex: "half" });
  const background: Promise<unknown>[] = [];
  const store = { afterContext: { after: (task: Promise<unknown>) => background.push(task) } };
  const res = await workAsyncStorage.run(store as never, async () =>
    handler(req, { params: Promise.resolve(params) } as never)
  );
  await Promise.all(background);
  return res;
}

/** Waits for something to happen, and fails if it doesn't. A test that hangs says nothing. */
export async function until(happened: () => boolean, what: string, ms = 3000): Promise<void> {
  for (const end = performance.now() + ms; !happened(); await new Promise(setImmediate)) {
    if (performance.now() > end) throw new Error(what);
  }
}
