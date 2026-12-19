// Weekly availability and bookable slots for supervisors.
// Times are wall-clock times in APP_TIMEZONE (default Asia/Dhaka) and are
// converted to UTC Date values for storage, so the server's own time zone
// does not matter.

const TIME_ZONE = process.env.APP_TIMEZONE || "Asia/Dhaka";
const SLOT_LENGTHS = [15, 20, 30, 45, 60];
const MAX_WINDOWS = 21;
const MIN_LEAD_MINUTES = 60;
const BOOKING_HORIZON_DAYS = 60;
const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

function parseTime(value) {
  const match = TIME_PATTERN.exec(String(value || "").trim());
  if (!match) {
    return null;
  }
  return Number(match[1]) * 60 + Number(match[2]);
}

function formatTime(minutes) {
  const h = String(Math.floor(minutes / 60)).padStart(2, "0");
  const m = String(minutes % 60).padStart(2, "0");
  return `${h}:${m}`;
}

// Returns { windows, error }. Windows are sorted and use "HH:MM" strings.
function validateAvailability(list, slotMinutes) {
  if (!Array.isArray(list)) {
    return { windows: [], error: "Availability must be a list of weekly time windows." };
  }
  if (list.length > MAX_WINDOWS) {
    return { windows: [], error: `Add at most ${MAX_WINDOWS} weekly time windows.` };
  }
  const windows = [];
  for (const item of list) {
    const dayOfWeek = Number(item && item.dayOfWeek);
    const start = parseTime(item && item.startTime);
    const end = parseTime(item && item.endTime);
    if (!Number.isInteger(dayOfWeek) || dayOfWeek < 0 || dayOfWeek > 6) {
      return { windows: [], error: "Each window needs a day of the week." };
    }
    if (start == null || end == null) {
      return { windows: [], error: "Times must use the 24-hour HH:MM format." };
    }
    if (end - start < slotMinutes) {
      return {
        windows: [],
        error: `${DAY_NAMES[dayOfWeek]} ${formatTime(start)}-${formatTime(end)} is shorter than one ${slotMinutes}-minute meeting.`
      };
    }
    windows.push({ dayOfWeek, start, end });
  }
  windows.sort((a, b) => a.dayOfWeek - b.dayOfWeek || a.start - b.start);
  for (let i = 1; i < windows.length; i += 1) {
    const prev = windows[i - 1];
    const cur = windows[i];
    if (prev.dayOfWeek === cur.dayOfWeek && cur.start < prev.end) {
      return { windows: [], error: `Two ${DAY_NAMES[cur.dayOfWeek]} windows overlap.` };
    }
  }
  return {
    windows: windows.map((w) => ({ dayOfWeek: w.dayOfWeek, startTime: formatTime(w.start), endTime: formatTime(w.end) })),
    error: ""
  };
}

// Wall-clock parts of an instant in the given time zone.
function zonedParts(date, timeZone = TIME_ZONE) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    weekday: "short"
  }).formatToParts(date);
  const get = (type) => parts.find((p) => p.type === type).value;
  return {
    year: Number(get("year")),
    month: Number(get("month")),
    day: Number(get("day")),
    hour: Number(get("hour")),
    minute: Number(get("minute")),
    second: Number(get("second")),
    dayOfWeek: DAY_NAMES.indexOf(get("weekday"))
  };
}

function offsetMinutes(date, timeZone = TIME_ZONE) {
  const p = zonedParts(date, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return Math.round((asUtc - Math.floor(date.getTime() / 1000) * 1000) / 60000);
}

// UTC Date for a wall-clock date + minutes after midnight in the time zone.
function zonedToUtc(year, month, day, minutes, timeZone = TIME_ZONE) {
  const guess = Date.UTC(year, month - 1, day, 0, minutes);
  const offset = offsetMinutes(new Date(guess), timeZone);
  return new Date(guess - offset * 60000);
}

function localDateString(date, timeZone = TIME_ZONE) {
  const p = zonedParts(date, timeZone);
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

function parseDate(value) {
  const match = DATE_PATTERN.exec(String(value || ""));
  if (!match) {
    return null;
  }
  const [, y, m, d] = match.map(Number);
  const check = new Date(Date.UTC(y, m - 1, d));
  if (check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d) {
    return null;
  }
  return { year: y, month: m, day: d };
}

// Days with their slots, starting at fromDate ("YYYY-MM-DD", local) for `days` days.
// bookedStarts: Set of ISO strings for slots already held by an active appointment.
function buildSlots({ availability, slotMinutes, fromDate, days = 7, bookedStarts = new Set(), now = new Date(), timeZone = TIME_ZONE }) {
  const from = parseDate(fromDate) || parseDate(localDateString(now, timeZone));
  const earliest = now.getTime() + MIN_LEAD_MINUTES * 60000;
  const latest = now.getTime() + BOOKING_HORIZON_DAYS * 24 * 60 * 60000;
  const result = [];
  for (let i = 0; i < days; i += 1) {
    const cal = new Date(Date.UTC(from.year, from.month - 1, from.day + i));
    const y = cal.getUTCFullYear();
    const m = cal.getUTCMonth() + 1;
    const d = cal.getUTCDate();
    const dayOfWeek = cal.getUTCDay();
    const slots = [];
    for (const w of availability.filter((item) => item.dayOfWeek === dayOfWeek)) {
      const start = parseTime(w.startTime);
      const end = parseTime(w.endTime);
      for (let t = start; t + slotMinutes <= end; t += slotMinutes) {
        const startAt = zonedToUtc(y, m, d, t, timeZone);
        if (startAt.getTime() < earliest || startAt.getTime() > latest) {
          continue;
        }
        const endAt = new Date(startAt.getTime() + slotMinutes * 60000);
        slots.push({
          startAt: startAt.toISOString(),
          endAt: endAt.toISOString(),
          time: formatTime(t),
          available: !bookedStarts.has(startAt.toISOString())
        });
      }
    }
    result.push({
      date: `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`,
      weekday: DAY_NAMES[dayOfWeek],
      slots
    });
  }
  return result;
}

// True when startAt is the start of a slot in the weekly availability and inside the booking window.
function isBookableSlot({ availability, slotMinutes, startAt, now = new Date(), timeZone = TIME_ZONE }) {
  const date = startAt instanceof Date ? startAt : new Date(startAt);
  if (Number.isNaN(date.getTime())) {
    return false;
  }
  const time = date.getTime();
  if (time < now.getTime() + MIN_LEAD_MINUTES * 60000 || time > now.getTime() + BOOKING_HORIZON_DAYS * 24 * 60 * 60000) {
    return false;
  }
  const p = zonedParts(date, timeZone);
  if (p.second !== 0 || date.getUTCMilliseconds() !== 0) {
    return false;
  }
  const minutes = p.hour * 60 + p.minute;
  return availability.some((w) => {
    const start = parseTime(w.startTime);
    const end = parseTime(w.endTime);
    return (
      w.dayOfWeek === p.dayOfWeek &&
      minutes >= start &&
      minutes + slotMinutes <= end &&
      (minutes - start) % slotMinutes === 0
    );
  });
}

module.exports = {
  TIME_ZONE,
  SLOT_LENGTHS,
  MIN_LEAD_MINUTES,
  BOOKING_HORIZON_DAYS,
  DAY_NAMES,
  parseTime,
  formatTime,
  validateAvailability,
  zonedParts,
  zonedToUtc,
  localDateString,
  parseDate,
  buildSlots,
  isBookableSlot
};
