export interface CalendarEventItem {
  id: string;
  title: string;
  start_time: string; // HH:MM in Europe/Prague (or '00:00' for all-day)
  end_time: string;   // HH:MM in Europe/Prague (or '23:59' for all-day)
  source: 'gcal';
  is_all_day: boolean;
  location: string | null;
}

const PRAGUE_TZ = 'Europe/Prague';

const ICS_DAY_TO_JS: Record<string, number> = {
  SU: 0,
  MO: 1,
  TU: 2,
  WE: 3,
  TH: 4,
  FR: 5,
  SA: 6,
};

function unescapeIcsText(raw: string): string {
  return raw
    .replace(/\\n/gi, ' ')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\')
    .trim();
}

function getTimeZoneOffsetMs(date: Date, timeZone: string): number {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).formatToParts(date);
    const get = (type: string) => Number(parts.find((p) => p.type === type)?.value || 0);
    const h = get('hour') === 24 ? 0 : get('hour');
    const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), h, get('minute'), get('second'));
    return asUtc - date.getTime();
  } catch {
    return 0;
  }
}

function wallClockToUtcMs(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
  timeZone: string
): number {
  const naiveUtc = Date.UTC(year, month - 1, day, hour, minute, second);
  const offset1 = getTimeZoneOffsetMs(new Date(naiveUtc), timeZone);
  const adjusted = naiveUtc - offset1;
  const offset2 = getTimeZoneOffsetMs(new Date(adjusted), timeZone);
  return naiveUtc - offset2;
}

function toPragueParts(utcMs: number): { dateIso: string; hhmm: string } {
  const dt = new Date(utcMs);
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: PRAGUE_TZ,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(dt);
    const get = (type: string) => parts.find((p) => p.type === type)?.value || '00';
    const hour = get('hour') === '24' ? '00' : get('hour');
    return {
      dateIso: `${get('year')}-${get('month')}-${get('day')}`,
      hhmm: `${hour}:${get('minute')}`,
    };
  } catch {
    const iso = dt.toISOString();
    return { dateIso: iso.slice(0, 10), hhmm: iso.slice(11, 16) };
  }
}

interface ParsedDt {
  isAllDay: boolean;
  dateIso: string; // YYYY-MM-DD (for all-day or Prague date)
  utcMs: number;
  wallYear: number;
  wallMonth: number;
  wallDay: number;
  wallHour: number;
  wallMinute: number;
  tzid: string;
}

function parseIcsDateProp(rawVal: string, params: Record<string, string>): ParsedDt | null {
  const val = rawVal.trim();
  const isDateOnly = params.VALUE === 'DATE' || /^\d{8}$/.test(val);
  const tzid = params.TZID || PRAGUE_TZ;

  if (isDateOnly) {
    const m = val.match(/^(\d{4})(\d{2})(\d{2})/);
    if (!m) return null;
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    const dateIso = `${m[1]}-${m[2]}-${m[3]}`;
    return {
      isAllDay: true,
      dateIso,
      utcMs: Date.UTC(y, mo - 1, d, 0, 0, 0),
      wallYear: y,
      wallMonth: mo,
      wallDay: d,
      wallHour: 0,
      wallMinute: 0,
      tzid: PRAGUE_TZ,
    };
  }

  const m = val.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/i);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const h = Number(m[4]);
  const mi = Number(m[5]);
  const s = Number(m[6] || 0);
  const isUtc = Boolean(m[7]);

  const utcMs = isUtc
    ? Date.UTC(y, mo - 1, d, h, mi, s)
    : wallClockToUtcMs(y, mo - 1 + 1, d, h, mi, s, tzid);

  const prague = toPragueParts(utcMs);
  return {
    isAllDay: false,
    dateIso: prague.dateIso,
    utcMs,
    wallYear: y,
    wallMonth: mo,
    wallDay: d,
    wallHour: h,
    wallMinute: mi,
    tzid: isUtc ? 'UTC' : tzid,
  };
}

function parseDurationMs(raw?: string): number {
  if (!raw) return 60 * 60_000;
  const m = raw.match(/P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?/i);
  if (!m) return 60 * 60_000;
  const weeks = Number(m[1] || 0);
  const days = Number(m[2] || 0);
  const hours = Number(m[3] || 0);
  const mins = Number(m[4] || 0);
  const secs = Number(m[5] || 0);
  return (((weeks * 7 + days) * 24 + hours) * 60 + mins) * 60_000 + secs * 1000;
}

function parseRRule(raw: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of raw.split(';')) {
    const [k, v] = part.split('=');
    if (k && v) out[k.trim().toUpperCase()] = v.trim();
  }
  return out;
}

function addDaysIso(iso: string, delta: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + delta));
  return dt.toISOString().slice(0, 10);
}

function dayDiff(fromIso: string, toIso: string): number {
  return Math.round(
    (Date.parse(`${toIso}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`)) / 86_400_000
  );
}

function matchesRRuleOnDate(
  start: ParsedDt,
  rruleRaw: string,
  targetDate: string,
  exdates: Set<string>
): boolean {
  if (exdates.has(targetDate)) return false;
  const diff = dayDiff(start.dateIso, targetDate);
  if (diff < 0) return false;

  const rule = parseRRule(rruleRaw);
  const freq = rule.FREQ;
  if (!freq) return false;

  const interval = Math.max(1, Number(rule.INTERVAL || 1));
  const count = rule.COUNT ? Number(rule.COUNT) : null;

  if (rule.UNTIL) {
    const untilParsed = parseIcsDateProp(rule.UNTIL, {});
    if (untilParsed && targetDate > untilParsed.dateIso) return false;
  }

  const [ty, tm, td] = targetDate.split('-').map(Number);
  const targetDow = new Date(Date.UTC(ty, tm - 1, td)).getUTCDay();

  if (freq === 'DAILY') {
    if (diff % interval !== 0) return false;
    const occIndex = diff / interval + 1;
    if (count !== null && occIndex > count) return false;
    return true;
  }

  if (freq === 'WEEKLY') {
    const [sy, sm, sd] = start.dateIso.split('-').map(Number);
    const startDow = new Date(Date.UTC(sy, sm - 1, sd)).getUTCDay();
    const byDays = rule.BYDAY
      ? rule.BYDAY.split(',')
          .map((d) => ICS_DAY_TO_JS[d.replace(/[^A-Z]/gi, '').toUpperCase()])
          .filter((n) => n !== undefined)
      : [startDow];

    if (!byDays.includes(targetDow)) return false;

    // Align both dates to Monday of their respective weeks
    const startMonOffset = startDow === 0 ? -6 : 1 - startDow;
    const targetMonOffset = targetDow === 0 ? -6 : 1 - targetDow;
    const startMonIso = addDaysIso(start.dateIso, startMonOffset);
    const targetMonIso = addDaysIso(targetDate, targetMonOffset);
    const weekDiff = Math.round(dayDiff(startMonIso, targetMonIso) / 7);
    if (weekDiff < 0 || weekDiff % interval !== 0) return false;

    if (count !== null) {
      const approxOccurrences = Math.floor(weekDiff / interval) * byDays.length + 1;
      if (approxOccurrences > count + byDays.length) return false;
    }
    return true;
  }

  if (freq === 'MONTHLY') {
    const [sy, sm, sd] = start.dateIso.split('-').map(Number);
    const monthDiff = (ty - sy) * 12 + (tm - sm);
    if (monthDiff < 0 || monthDiff % interval !== 0) return false;
    if (td !== sd) return false;
    if (count !== null && monthDiff / interval + 1 > count) return false;
    return true;
  }

  if (freq === 'YEARLY') {
    const [sy, sm, sd] = start.dateIso.split('-').map(Number);
    const yearDiff = ty - sy;
    if (yearDiff < 0 || yearDiff % interval !== 0) return false;
    if (tm !== sm || td !== sd) return false;
    if (count !== null && yearDiff / interval + 1 > count) return false;
    return true;
  }

  return false;
}

/**
 * Parses an RFC 5545 .ics calendar feed and extracts all events occurring on targetDate (YYYY-MM-DD)
 * in Europe/Prague timezone, including recurring RRULE events and all-day events.
 */
export function parseIcsEventsForDate(icsText: string, targetDate: string): CalendarEventItem[] {
  // Unfold RFC 5545 folded lines
  const unfolded = icsText.replace(/\r?\n[ \t]/g, '');
  const lines = unfolded.split(/\r?\n/);

  const events: CalendarEventItem[] = [];
  let inEvent = false;
  let props: Array<{ name: string; params: Record<string, string>; value: string }> = [];

  const flushEvent = () => {
    const getProp = (name: string) => props.find((p) => p.name === name);
    const status = getProp('STATUS')?.value?.toUpperCase();
    if (status === 'CANCELLED') return;

    const dtStartProp = getProp('DTSTART');
    if (!dtStartProp) return;
    const start = parseIcsDateProp(dtStartProp.value, dtStartProp.params);
    if (!start) return;

    const dtEndProp = getProp('DTEND');
    const end = dtEndProp ? parseIcsDateProp(dtEndProp.value, dtEndProp.params) : null;
    const durationProp = getProp('DURATION');
    const rruleProp = getProp('RRULE');
    const uid = getProp('UID')?.value || crypto.randomUUID();
    const title = unescapeIcsText(getProp('SUMMARY')?.value || 'Событие');
    const locationRaw = getProp('LOCATION')?.value;
    const location = locationRaw ? unescapeIcsText(locationRaw) : null;

    // Collect EXDATEs
    const exdates = new Set<string>();
    for (const p of props) {
      if (p.name === 'EXDATE') {
        for (const token of p.value.split(',')) {
          const ex = parseIcsDateProp(token, p.params);
          if (ex) exdates.add(ex.dateIso);
        }
      }
    }

    const durationMs = end
      ? Math.max(0, end.utcMs - start.utcMs)
      : parseDurationMs(durationProp?.value);

    // Determine whether this event falls on targetDate
    let matches = false;
    if (start.isAllDay) {
      if (rruleProp) {
        matches = matchesRRuleOnDate(start, rruleProp.value, targetDate, exdates);
      } else {
        const endDateIso = end ? end.dateIso : addDaysIso(start.dateIso, 1);
        matches = targetDate >= start.dateIso && targetDate < endDateIso;
      }
      if (matches) {
        events.push({
          id: `gcal_${uid}_${targetDate}`,
          title,
          start_time: '00:00',
          end_time: '23:59',
          source: 'gcal',
          is_all_day: true,
          location,
        });
      }
      return;
    }

    // Timed event
    if (start.dateIso === targetDate && !exdates.has(targetDate)) {
      const s = toPragueParts(start.utcMs);
      const e = toPragueParts(start.utcMs + Math.max(15 * 60_000, durationMs));
      events.push({
        id: `gcal_${uid}_${targetDate}`,
        title,
        start_time: s.hhmm,
        end_time: e.dateIso > targetDate ? '23:59' : e.hhmm,
        source: 'gcal',
        is_all_day: false,
        location,
      });
      return;
    }

    if (rruleProp && matchesRRuleOnDate(start, rruleProp.value, targetDate, exdates)) {
      const [ty, tm, td] = targetDate.split('-').map(Number);
      // Reconstruct occurrence start time in the event's original timezone so DST stays accurate
      const occUtcMs =
        start.tzid === 'UTC'
          ? Date.UTC(ty, tm - 1, td, start.wallHour, start.wallMinute, 0)
          : wallClockToUtcMs(ty, tm, td, start.wallHour, start.wallMinute, 0, start.tzid);
      const s = toPragueParts(occUtcMs);
      const e = toPragueParts(occUtcMs + Math.max(15 * 60_000, durationMs));
      events.push({
        id: `gcal_${uid}_${targetDate}`,
        title,
        start_time: s.hhmm,
        end_time: e.dateIso > targetDate ? '23:59' : e.hhmm,
        source: 'gcal',
        is_all_day: false,
        location,
      });
    }
  };

  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') {
      inEvent = true;
      props = [];
      continue;
    }
    if (line === 'END:VEVENT') {
      if (inEvent) flushEvent();
      inEvent = false;
      props = [];
      continue;
    }
    if (!inEvent || !line) continue;

    const colonIdx = line.indexOf(':');
    if (colonIdx < 0) continue;
    const left = line.slice(0, colonIdx);
    const value = line.slice(colonIdx + 1);
    const [rawName, ...paramParts] = left.split(';');
    const name = rawName.trim().toUpperCase();
    const params: Record<string, string> = {};
    for (const part of paramParts) {
      const eq = part.indexOf('=');
      if (eq > 0) {
        params[part.slice(0, eq).trim().toUpperCase()] = part
          .slice(eq + 1)
          .trim()
          .replace(/^"|"$/g, '');
      }
    }
    props.push({ name, params, value });
  }

  // Deduplicate by id and sort: all-day first, then by start_time
  const unique = new Map<string, CalendarEventItem>();
  for (const ev of events) {
    unique.set(ev.id, ev);
  }
  return Array.from(unique.values()).sort((a, b) => {
    if (a.is_all_day && !b.is_all_day) return -1;
    if (!a.is_all_day && b.is_all_day) return 1;
    return a.start_time.localeCompare(b.start_time);
  });
}
