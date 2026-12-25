import type { CallReminder } from "./types";

function toIcsDate(iso: string): string {
  const d = new Date(iso);
  return d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

export function formatReminderWhen(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();

  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const isTomorrow =
    d.getFullYear() === tomorrow.getFullYear() &&
    d.getMonth() === tomorrow.getMonth() &&
    d.getDate() === tomorrow.getDate();

  const timeStr = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  if (sameDay) return `Today · ${timeStr}`;
  if (isTomorrow) return `Tomorrow · ${timeStr}`;
  const dayStr = d.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
  return `${dayStr} · ${timeStr}`;
}

export function downloadReminderIcs(rem: CallReminder, memberName: string): void {
  if (typeof window === "undefined") return;
  const start = toIcsDate(rem.dueAt);
  const endIso = new Date(new Date(rem.dueAt).getTime() + 15 * 60 * 1000).toISOString();
  const end = toIcsDate(endIso);

  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Kaapi and Call//Family Reminders//EN",
    "BEGIN:VEVENT",
    `UID:${rem.id}@kaapiandcall.local`,
    `DTSTAMP:${toIcsDate(new Date().toISOString())}`,
    `DTSTART:${start}`,
    `DTEND:${end}`,
    `SUMMARY:Call ${memberName} — ${rem.title.replace(/[\r\n]+/g, " ")}`,
    `DESCRIPTION:Gentle reminder from Kaapi & Call.`,
    ...(rem.recurrence === "daily"
      ? ["RRULE:FREQ=DAILY"]
      : rem.recurrence === "weekly"
        ? ["RRULE:FREQ=WEEKLY"]
        : []),
    "END:VEVENT",
    "END:VCALENDAR",
  ];

  const blob = new Blob([lines.join("\r\n")], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `kaapi-call-${memberName.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.ics`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
