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
  return atWall(Date.UTC(today.year, today.month - 1, today.day + daysAhead, 18, 30), timeZone);
}

/** The instant when the zone's clock shows `wall`, which is written as if it were UTC. */
function atWall(wall: number, timeZone: string): Date {
  // The second pass corrects for a clock change between the guess and the real time.
  const guess = wall - offset(wall, timeZone);
  return new Date(wall - offset(guess, timeZone));
}

const DAY_MS = 86_400_000;

/**
 * Something that is due every `days` days: when it was last due, and when it is due next. The next one is
 * always after both `now` and `due`. It keeps its clock time where the person is, if we know where that is.
 * Worked out with arithmetic, never a loop, because `due` can be any date at all.
 */
export function repeatsAround(due: Date, days: 1 | 7, now: Date, timeZone?: string): [last: Date, next: Date] {
  const start = due.getTime();
  const every = days * DAY_MS;
  let at = (n: number) => new Date(start + n * every);
  const ahead = isTimeZone(timeZone) ? offset(start, timeZone) : NaN;
  // Before the year 100 the calendar arithmetic is wrong, and so is this
  if (Math.abs(ahead) <= DAY_MS) at = (n) => (n === 0 ? due : atWall(start + ahead + n * every, timeZone!));

  const late = Math.max(1, Math.floor((now.getTime() - start) / every));
  // A clock change moves it by an hour, so the right one is this or one of the next two
  const next = [late, late + 1, late + 2].find((n) => at(n) > now) ?? late + 2;
  return [at(next - 1), at(next)];
}

/** A date someone chose for a reminder, or null if it can't be read or can't be meant. */
export function reminderDate(value: unknown): Date | null {
  const date = new Date(value as string);
  const days = (date.getTime() - Date.now()) / DAY_MS;
  return days >= -365 && days <= 3653 ? date : null;
}

/** 0 morning, 1 afternoon, 2 evening, 3 night. By this phone's clock if we don't know the person's time zone. */
export function partOfDay(now: Date, timeZone?: string): 0 | 1 | 2 | 3 {
  const hour = isTimeZone(timeZone) ? wallClock(now, timeZone).hour : now.getHours();
  return hour < 5 ? 3 : hour < 12 ? 0 : hour < 17 ? 1 : hour < 21 ? 2 : 3;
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
