// Times in a person's own time zone. Never the server's zone.

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** What the clock and calendar show in `timeZone` at the instant `at`. */
function wallClock(at: Date, timeZone: string) {
  const unknown = () => new RangeError(`Unknown time zone: "${timeZone}"`);
  // Intl silently uses the server's zone when it gets undefined.
  if (!timeZone) throw unknown();
  let format: Intl.DateTimeFormat;
  try {
    format = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
    });
  } catch {
    throw unknown();
  }
  const parts = Object.fromEntries(format.formatToParts(at).map((p) => [p.type, Number(p.value)]));
  return { year: parts.year, month: parts.month, day: parts.day, hour: parts.hour, minute: parts.minute };
}

/** Is it a place Intl knows? An offset such as +05:30 isn't a place, so it doesn't count. */
export function isTimeZone(value: unknown): value is string {
  if (typeof value !== "string" || !/^[A-Za-z]/.test(value)) return false;
  try {
    wallClock(new Date(0), value);
    return true;
  } catch {
    return false;
  }
}

/** How far the zone's clock is ahead of UTC at `utc`, in milliseconds. */
function offset(utc: number, timeZone: string): number {
  const w = wallClock(new Date(utc), timeZone);
  return Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute) - utc;
}

/**
 * 18:30 on the person's date, `daysAhead` calendar days after their today at `now`.
 * With daysAhead 0 this can be in the past. The caller decides what to do then.
 */
export function eveningFor(timeZone: string, daysAhead: number, now: Date): Date {
  const today = wallClock(now, timeZone);
  const wall = Date.UTC(today.year, today.month - 1, today.day + daysAhead, 18, 30);
  // The second pass corrects for a clock change between the guess and the real time.
  const guess = wall - offset(wall, timeZone);
  return new Date(wall - offset(guess, timeZone));
}

export function isSameLocalDay(a: Date, b: Date, timeZone: string): boolean {
  const x = wallClock(a, timeZone);
  const y = wallClock(b, timeZone);
  return x.year === y.year && x.month === y.month && x.day === y.day;
}

function words(at: Date, timeZone: string) {
  const w = wallClock(at, timeZone);
  const weekday = DAYS[new Date(Date.UTC(w.year, w.month - 1, w.day)).getUTCDay()];
  const time = `${w.hour % 12 || 12}:${String(w.minute).padStart(2, "0")} ${w.hour < 12 ? "AM" : "PM"}`;
  return { weekday, date: `${weekday} ${w.day} ${MONTHS[w.month - 1]}`, time };
}

/** One time if both clocks read the same, otherwise the elder's and then yours. */
export function formatBoth(at: Date, theirs: string, mine: string, theirName: string): string {
  const a = words(at, theirs);
  const b = words(at, mine);
  const sameDate = a.date === b.date;
  if (sameDate && a.time === b.time) return `${a.date}, ${a.time}`;
  const myDay = sameDate ? "" : ` ${b.weekday}`;
  return `${a.date}, ${a.time} for ${theirName}, ${b.time}${myDay} for you`;
}
