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

// Each family has its own channel, so an update can't reach another family's phones
const channel = (familyId: string) => `family:${familyId}`;

export function emitLiveUpdate(familyId: string, topic: LiveUpdateEvent["topic"]): void {
  const event: LiveUpdateEvent = {
    topic,
    at: new Date().toISOString(),
  };
  bus.emit(channel(familyId), event);
}

export function subscribeLiveUpdates(
  familyId: string,
  listener: (event: LiveUpdateEvent) => void
): () => void {
  bus.on(channel(familyId), listener);
  return () => {
    bus.off(channel(familyId), listener);
  };
}
