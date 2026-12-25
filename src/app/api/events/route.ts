import { NextResponse } from "next/server";
import { subscribeLiveUpdates } from "@/lib/events";
import { getSession, NO_STORE, privateRoute } from "@/lib/session";

export const dynamic = "force-dynamic";

export const GET = privateRoute({}, async ({ req, session }) => {
  const encoder = new TextEncoder();
  let stop = () => {};

  const stream = new ReadableStream({
    start(controller) {
      const send = (text: string) => {
        try {
          // Looked up again each time, because the link may have been reset since this stream opened
          if (getSession(req)?.role !== "caller") {
            stop();
            controller.close();
            return;
          }
          controller.enqueue(encoder.encode(text));
        } catch {
          // stream already closed
        }
      };
      const unsubscribe = subscribeLiveUpdates(session.familyId, (event) =>
        send(`data: ${JSON.stringify(event)}\n\n`)
      );
      const heartbeat = setInterval(() => send(": keepalive\n\n"), 20000);
      stop = () => {
        clearInterval(heartbeat);
        unsubscribe();
      };
      send(`data: ${JSON.stringify({ topic: "connected" })}\n\n`);
    },
    cancel() {
      stop();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": `${NO_STORE}, no-transform`,
      Connection: "keep-alive",
    },
  });
});
