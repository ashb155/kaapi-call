import { EventEmitter } from "node:events";

export interface LiveUpdateEvent {
  topic: "notes" | "calls" | "reminders" | "episode" | "memories" | "members" | "family";
  at: string;
}

const globalForEvents = globalThis as unknown as {
  __kaapiEventBus?: EventEmitter;
};

const bus = globalForEvents.__kaapiEventBus ?? new EventEmitter();
bus.setMaxListeners(100);
globalForEvents.__kaapiEventBus = bus;

export function emitLiveUpdate(topic: LiveUpdateEvent["topic"]): void {
  const event: LiveUpdateEvent = {
    topic,
    at: new Date().toISOString(),
  };
  bus.emit("update", event);
}

export function subscribeLiveUpdates(
  listener: (event: LiveUpdateEvent) => void
): () => void {
  bus.on("update", listener);
  return () => {
    bus.off("update", listener);
  };
}
