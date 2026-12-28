import type { CallReminder, FamilyMember } from "./types";
import { eveningFor, isTimeZone } from "./when";

function toIcsDate(iso: string): string {
  const d = new Date(iso);
  return d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/[\r\n]+/g, "\\n")
    .replace(/,/g, "\\,")
    .replace(/;/g, "\\;");
}

/** Next upcoming Sunday at 10:00 UTC (or local offset-safe morning slot) as a Date. */
function nextSundayMorning(now: Date): Date {
  const daysUntilSunday = (7 - now.getUTCDay()) % 7 || 7;
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + daysUntilSunday, 4, 30)); // 10:00 IST
}

function triggerDownload(ics: string, filename: string): void {
  if (typeof window === "undefined") return;
  const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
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

  triggerDownload(lines.join("\r\n"), `kaapi-call-${memberName.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.ics`);
}

/**
 * Pure RFC 5545 generator for the whole family's recurring call cadence plus the weekly
 * Sunday Radio catch-up. Gives native Google/Apple Calendar notifications with no cron server.
 */
export function buildFamilyScheduleIcs(
  members: Array<Pick<FamilyMember, "id" | "name" | "relation" | "targetEveryDays" | "timezone">>,
  meId: string,
  now = new Date()
): string {
  const stamp = toIcsDate(now.toISOString());
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Kaapi and Call//Family Schedule//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "X-WR-CALNAME:Kaapi & Call · Family Schedule",
  ];

  for (const m of members) {
    if (m.id === meId) continue;
    const interval = Math.max(1, Math.min(365, Math.round(Number(m.targetEveryDays) || 4)));
    let startDate: Date;
    if (isTimeZone(m.timezone)) {
      const todayEve = eveningFor(m.timezone, 0, now);
      startDate = todayEve.getTime() > now.getTime() ? todayEve : eveningFor(m.timezone, 1, now);
    } else {
      startDate = new Date(now.getTime() + 24 * 60 * 60 * 1000);
      startDate.setUTCHours(13, 0, 0, 0); // 18:30 IST fallback
    }
    const endDate = new Date(startDate.getTime() + 15 * 60 * 1000);
    const label = m.relation ? `${m.name} (${m.relation})` : m.name;

    lines.push(
      "BEGIN:VEVENT",
      `UID:schedule-${m.id.replace(/[^a-zA-Z0-9_-]/g, "")}@kaapiandcall.local`,
      `DTSTAMP:${stamp}`,
      `DTSTART:${toIcsDate(startDate.toISOString())}`,
      `DTEND:${toIcsDate(endDate.toISOString())}`,
      `RRULE:FREQ=DAILY;INTERVAL=${interval}`,
      `SUMMARY:${escapeIcsText(`Call ${label}`)}`,
      `DESCRIPTION:${escapeIcsText(`Every ${interval} ${interval === 1 ? "day" : "days"} — gentle nudge from Kaapi & Call.`)}`,
      "BEGIN:VALARM",
      "TRIGGER:-PT15M",
      "ACTION:DISPLAY",
      `DESCRIPTION:${escapeIcsText(`Time to call ${m.name}`)}`,
      "END:VALARM",
      "END:VEVENT"
    );
  }

  const sundayStart = nextSundayMorning(now);
  const sundayEnd = new Date(sundayStart.getTime() + 20 * 60 * 1000);
  lines.push(
    "BEGIN:VEVENT",
    "UID:sunday-radio@kaapiandcall.local",
    `DTSTAMP:${stamp}`,
    `DTSTART:${toIcsDate(sundayStart.toISOString())}`,
    `DTEND:${toIcsDate(sundayEnd.toISOString())}`,
    "RRULE:FREQ=WEEKLY;BYDAY=SU",
    "SUMMARY:Kaapi & Call · Sunday Radio",
    "DESCRIPTION:Weekly family voice-note catch-up.",
    "BEGIN:VALARM",
    "TRIGGER:-PT10M",
    "ACTION:DISPLAY",
    "DESCRIPTION:Sunday Radio is ready for your morning kaapi.",
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR"
  );

  return lines.join("\r\n");
}

export function downloadFamilyScheduleIcs(
  members: Array<Pick<FamilyMember, "id" | "name" | "relation" | "targetEveryDays" | "timezone">>,
  meId: string
): void {
  triggerDownload(buildFamilyScheduleIcs(members, meId), "kaapi-call-family-schedule.ics");
}
