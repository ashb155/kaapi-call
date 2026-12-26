import { sendForm } from "./drafts";
import { isOver, redraw, store, type KeptRow } from "./phone-store";
import type { MemoryItem } from "./types";

// Every memory story the server hasn't confirmed, as note-box.ts does for notes: it is stored on this phone
// before it is sent, sent once at a time, and let go only when the server's answer shows its id.

export interface UnsentStory {
  readonly id: string; // from newId
  readonly meId: string; // whose link was open when it was made
  readonly memoryId: string;
  readonly audioBlob: Blob;
}

let stories: UnsentStory[] = [];
const sending = new Set<string>();

/** Mine only. */
export const waitingStories = (meId: string) => stories.filter((s) => s.meId === meId);
export const hasStories = () => stories.length > 0;
export const isSendingStory = (id: string) => sending.has(id);

/** On screen at once, and in this phone's storage when the promise settles. */
export function keepStory(story: UnsentStory): Promise<void> {
  if (isOver(story.meId)) return Promise.resolve(); // a microphone that finished late
  if (!stories.some((s) => s.id === story.id)) stories = [...stories, story];
  redraw();
  return store([{ id: story.id, meId: story.meId, kind: "story", story }]);
}

/** Its owner removed it, or the server has it. */
export function dropStory(id: string): void {
  stories = stories.filter((s) => s.id !== id);
  store([], [id]);
  redraw();
}

/** Their sample is over. */
export function forgetStories(meId: string): void {
  for (const story of waitingStories(meId)) dropStory(story.id);
}

export function restoreStories(rows: KeptRow[]): void {
  for (const row of rows) if (row.kind === "story" && !stories.some((s) => s.id === row.id)) stories = [...stories, row.story];
  redraw();
}

/** An answer can be lost after a story was saved. Then its id turns up on a card by itself. */
export function settleStories(memories: MemoryItem[]): void {
  for (const { id } of stories) if (memories.some((m) => m.storyId === id)) dropStory(id);
}

export interface StoryAnswer {
  memories: MemoryItem[];
  reason?: string; // why its words aren't written out
}

/** Null when there is nothing to say: it is being sent already, or it turned up while we waited. */
export async function sendStory(story: UnsentStory): Promise<StoryAnswer | null> {
  if (sending.has(story.id)) return null;
  sending.add(story.id);
  try {
    await keepStory(story);
    const form = new FormData();
    form.append("id", story.id);
    form.append("memoryId", story.memoryId);
    form.append("file", story.audioBlob, "memory-story.webm");
    const answer = await sendForm(story.meId, "/api/memory-story", form, story.audioBlob);
    // A Wi-Fi login page can answer 200 too. Only a card with this id says that it was saved.
    if (!answer?.memories?.some((m: MemoryItem) => m.storyId === story.id)) throw new Error("That wasn't saved. Please try again.");
    dropStory(story.id);
    return answer;
  } catch (err) {
    if (!stories.some((s) => s.id === story.id)) return null;
    throw err;
  } finally {
    sending.delete(story.id);
    redraw();
  }
}
