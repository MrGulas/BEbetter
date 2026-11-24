import type { TripExpenseRow } from './schema';

export interface TripWaypoint {
  id: string;
  name: string;
  km: number;
  ele?: number;
  lat?: number;
  lon?: number;
  note?: string;
}

export interface TripPlace {
  id: string;
  name: string;
  category: string;
  categoryGroup?: 'food' | 'grocery' | 'sights' | 'other';
  description: string;
  rating?: number | null;
  priceEstimate?: string | null;
  openingHours?: string | null;
  distanceLabel?: string | null;
  highlightReview?: string | null;
  address?: string | null;
  lat?: number | null;
  lon?: number | null;
  mapsUrl: string;
  mapyCzUrl?: string | null;
}

export interface PackingItem {
  id: string;
  name: string;
  scope: 'personal' | 'shared';
  weightGrams: number;
  packed: boolean;
  gearId?: string | null;
  category?: string | null;
  assignedTo?: string | null;
}

export interface TripPhoto {
  id: string;
  name: string;
  url: string;
  thumbUrl?: string;
  uploadedBy?: string;
  uploadedAt: string;
  sizeBytes?: number;
}

export interface CustomWeatherLocation {
  name: string;
  lat: number;
  lon: number;
}

export type PaceMode = 'hike' | 'run' | 'custom';

export interface TripMetadataEnvelope {
  waypoints: TripWaypoint[];
  places: TripPlace[];
  packingList: PackingItem[];
  participants: string[];
  photos: TripPhoto[];
  deletedPhotoIds: string[];
  memberIbans: Record<string, string>;
  plannedStartTime?: string; // HH:MM e.g. '09:00'
  paceMode?: PaceMode;
  paceMinPerKm?: number; // e.g. 6.5 (6:30 min/km) or 12 (12:00 min/km)
  customFinishTime?: string | null; // HH:MM when paceMode === 'custom'
  customWeatherLocation?: CustomWeatherLocation | null;
}

export interface TransitDeparture {
  id: string;
  line: string; // Carrier name &/or line (e.g. "FlixBus", "RegioJet", "České dráhy")
  mode: 'bus' | 'train';
  station: string;
  departureTime: string; // HH:MM (24h)
  price?: string; // e.g. "149 CZK"
  ticketUrl?: string; // Direct URL to carrier or ticket shop
  notes?: string;
}

export interface SettlementTransfer {
  from: string;
  to: string;
  amount: number;
  currency: string;
}

export function parseTripMetadata(raw?: string | null): TripMetadataEnvelope {
  const empty: TripMetadataEnvelope = {
    waypoints: [],
    places: [],
    packingList: [],
    participants: ['Vanya'],
    photos: [],
    deletedPhotoIds: [],
    memberIbans: {},
    plannedStartTime: '09:00',
    paceMode: 'hike',
    paceMinPerKm: 12,
    customFinishTime: null,
  };

  if (!raw || !raw.trim()) return empty;

  try {
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) {
      const waypoints: TripWaypoint[] = parsed.map((item, idx) => {
        const w = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
        return {
          id: String(w.id ?? `wp-${idx}`),
          name: String(w.name ?? w.title ?? `Точка ${idx + 1}`),
          km: Number(w.km) || 0,
          ele: w.ele != null ? Number(w.ele) : undefined,
          lat: w.lat != null ? Number(w.lat) : undefined,
          lon: w.lon != null ? Number(w.lon) : undefined,
          note: typeof w.note === 'string' ? w.note : undefined,
        };
      });
      return { ...empty, waypoints };
    }

    if (parsed && typeof parsed === 'object') {
      const obj = parsed as Partial<TripMetadataEnvelope>;
      return {
        waypoints: Array.isArray(obj.waypoints) ? obj.waypoints : [],
        places: Array.isArray(obj.places) ? obj.places : [],
        packingList: Array.isArray(obj.packingList) ? obj.packingList : [],
        participants:
          Array.isArray(obj.participants) && obj.participants.length > 0
            ? obj.participants
            : ['Vanya'],
        photos: Array.isArray(obj.photos) ? obj.photos : [],
        deletedPhotoIds: Array.isArray(obj.deletedPhotoIds) ? obj.deletedPhotoIds : [],
        memberIbans:
          obj.memberIbans && typeof obj.memberIbans === 'object' ? obj.memberIbans : {},
        plannedStartTime:
          typeof obj.plannedStartTime === 'string' && /^\d{2}:\d{2}$/.test(obj.plannedStartTime)
            ? obj.plannedStartTime
            : '09:00',
        paceMode:
          obj.paceMode === 'run' || obj.paceMode === 'custom' || obj.paceMode === 'hike'
            ? obj.paceMode
            : 'hike',
        paceMinPerKm:
          typeof obj.paceMinPerKm === 'number' &&
          Number.isFinite(obj.paceMinPerKm) &&
          obj.paceMinPerKm >= 3 &&
          obj.paceMinPerKm <= 30
            ? obj.paceMinPerKm
            : obj.paceMode === 'run'
              ? 6.5
              : 12,
        customFinishTime:
          typeof obj.customFinishTime === 'string' && /^\d{2}:\d{2}$/.test(obj.customFinishTime)
            ? obj.customFinishTime
            : null,
        customWeatherLocation:
          obj.customWeatherLocation &&
          typeof obj.customWeatherLocation === 'object' &&
          Number.isFinite(Number(obj.customWeatherLocation.lat)) &&
          Number.isFinite(Number(obj.customWeatherLocation.lon))
            ? {
                name: String(obj.customWeatherLocation.name || ''),
                lat: Number(obj.customWeatherLocation.lat),
                lon: Number(obj.customWeatherLocation.lon),
              }
            : null,
      };
    }
  } catch {
    return empty;
  }

  return empty;
}

export function parseTransitList(raw?: string | null): TransitDeparture[] {
  if (!raw || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
      .map((x, idx) => ({
        id: String(x.id ?? `tr-${idx}`),
        line: String(x.line ?? 'Автобус'),
        mode: x.mode === 'train' ? 'train' : 'bus',
        station: String(x.station ?? ''),
        departureTime: String(x.departureTime ?? '18:00'),
        price: typeof x.price === 'string' && x.price.trim() ? x.price.trim() : undefined,
        ticketUrl:
          typeof x.ticketUrl === 'string' && x.ticketUrl.trim() ? x.ticketUrl.trim() : undefined,
        notes: typeof x.notes === 'string' ? x.notes : undefined,
      }));
  } catch {
    return [];
  }
}

export function normalizeExternalUrl(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^[a-z0-9.-]+\.[a-z]{2,}(\/.*)?$/i.test(trimmed)) {
    return `https://${trimmed}`;
  }
  return null;
}

const KNOWN_CARRIER_URLS: Array<{ match: RegExp; url: string; label: string }> = [
  { match: /flix/i, url: 'https://www.flixbus.cz/', label: 'FlixBus' },
  { match: /regiojet|student\s*agency/i, url: 'https://regiojet.cz/', label: 'RegioJet' },
  { match: /\b(cd|čd)\b|ceske\s*drahy|české\s*dráhy/i, url: 'https://www.cd.cz/', label: 'České dráhy' },
  { match: /leo\s*express/i, url: 'https://www.leoexpress.com/', label: 'Leo Express' },
  { match: /arriva/i, url: 'https://www.arriva.cz/', label: 'Arriva' },
  { match: /\bpid\b|litacka|lítačka/i, url: 'https://pid.cz/', label: 'PID' },
  { match: /dpmlj/i, url: 'https://www.dpmlj.cz/', label: 'DPMLJ' },
  { match: /oebb|öbb/i, url: 'https://www.oebb.at/', label: 'ÖBB' },
  { match: /deutsche\s*bahn|\bdb\b/i, url: 'https://www.bahn.de/', label: 'DB' },
];

export function resolveTransitTicketLink(tr: TransitDeparture): {
  url: string;
  label: string;
  isDirect: boolean;
} {
  const direct = normalizeExternalUrl(tr.ticketUrl);
  if (direct) {
    return { url: direct, label: 'Купить билет', isDirect: true };
  }
  for (const c of KNOWN_CARRIER_URLS) {
    if (c.match.test(tr.line)) {
      return { url: c.url, label: `Билеты · ${c.label}`, isDirect: false };
    }
  }
  return { url: 'https://idos.cz/', label: 'Билеты · IDOS', isDirect: false };
}

/**
 * Formats minutes clearly in Russian hours & minutes (e.g. "2ч 15м", "45м", "3ч").
 */
export function formatDurationHM(totalMinutes: number): string {
  const m = Math.max(0, Math.round(Math.abs(totalMinutes) || 0));
  const hours = Math.floor(m / 60);
  const mins = m % 60;
  if (hours === 0) return `${mins}м`;
  if (mins === 0) return `${hours}ч`;
  return `${hours}ч ${mins}м`;
}

/**
 * Formats decimal minutes per km as "MM:SS /км" (e.g. 6.5 -> "6:30 /км").
 */
export function formatPaceMinKm(paceMinPerKm: number): string {
  const safe = Math.max(2, Math.min(30, Number(paceMinPerKm) || 12));
  const mins = Math.floor(safe);
  const secs = Math.round((safe - mins) * 60);
  if (secs === 60) return `${mins + 1}:00 /км`;
  return `${mins}:${String(secs).padStart(2, '0')} /км`;
}

const TRANSLIT_MAP: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z',
  и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r',
  с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch',
  ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
  á: 'a', č: 'c', ď: 'd', é: 'e', ě: 'e', í: 'i', ň: 'n', ó: 'o', ř: 'r',
  š: 's', ť: 't', ú: 'u', ů: 'u', ý: 'y', ž: 'z',
  ä: 'a', ö: 'o', ü: 'u', ß: 'ss', ł: 'l', ń: 'n', ś: 's', ź: 'z', ż: 'z',
};

/**
 * Turns a trip title (Russian, Czech, or English) into a clean, short URL slug,
 * e.g. "Trail Run Jested" -> "trail-run-jested", "Йештед" -> "yeshted".
 */
export function slugifyTripTitle(title?: string | null): string {
  if (!title) return 'trip';
  const lowered = title.trim().toLowerCase();
  let out = '';
  for (const ch of lowered) {
    if (ch in TRANSLIT_MAP) {
      out += TRANSLIT_MAP[ch];
    } else if (/[a-z0-9]/.test(ch)) {
      out += ch;
    } else if (/[\s_\-/.,]+/.test(ch)) {
      out += '-';
    }
  }
  const clean = out.replace(/-+/g, '-').replace(/^-|-$/g, '');
  return clean || 'trip';
}

/**
 * Calculates the minimum number of transfers required to settle all debts per currency.
 */
export function calculateMinimalSettlements(
  expenses: TripExpenseRow[],
  knownParticipants: string[]
): {
  transfers: SettlementTransfer[];
  balancesByCurrency: Record<string, Record<string, number>>;
  totalsByCurrency: Record<string, number>;
  allPeople: string[];
} {
  const peopleSet = new Set<string>(
    knownParticipants.map((p) => p.trim()).filter(Boolean)
  );

  for (const exp of expenses) {
    if (exp.paid_by?.trim()) peopleSet.add(exp.paid_by.trim());
    if (exp.split_between && exp.split_between.trim().toLowerCase() !== 'all') {
      exp.split_between
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .forEach((p) => peopleSet.add(p));
    }
  }

  const allPeople = Array.from(peopleSet);
  const balancesByCurrency: Record<string, Record<string, number>> = {};
  const totalsByCurrency: Record<string, number> = {};

  for (const exp of expenses) {
    const amount = Number(exp.amount) || 0;
    if (amount <= 0) continue;
    const currency = (exp.currency || 'CZK').toUpperCase();
    const payer = exp.paid_by?.trim() || 'Unknown';

    if (!balancesByCurrency[currency]) {
      balancesByCurrency[currency] = {};
      for (const p of allPeople) balancesByCurrency[currency][p] = 0;
    }
    if (balancesByCurrency[currency][payer] === undefined) {
      balancesByCurrency[currency][payer] = 0;
    }

    totalsByCurrency[currency] = (totalsByCurrency[currency] || 0) + amount;

    const rawSplit = (exp.split_between || 'all').trim();
    const splitList =
      rawSplit.toLowerCase() === 'all' || rawSplit === ''
        ? allPeople.length > 0
          ? allPeople
          : [payer]
        : rawSplit
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean);

    const share = amount / Math.max(1, splitList.length);
    balancesByCurrency[currency][payer] += amount;

    for (const member of splitList) {
      if (balancesByCurrency[currency][member] === undefined) {
        balancesByCurrency[currency][member] = 0;
      }
      balancesByCurrency[currency][member] -= share;
    }
  }

  const transfers: SettlementTransfer[] = [];

  for (const [currency, map] of Object.entries(balancesByCurrency)) {
    const debtors: Array<{ name: string; amount: number }> = [];
    const creditors: Array<{ name: string; amount: number }> = [];

    for (const [name, net] of Object.entries(map)) {
      const rounded = Math.round(net * 100) / 100;
      if (rounded < -0.01) {
        debtors.push({ name, amount: -rounded });
      } else if (rounded > 0.01) {
        creditors.push({ name, amount: rounded });
      }
    }

    debtors.sort((a, b) => b.amount - a.amount);
    creditors.sort((a, b) => b.amount - a.amount);

    let i = 0;
    let j = 0;
    while (i < debtors.length && j < creditors.length) {
      const d = debtors[i];
      const c = creditors[j];
      const settled = Math.min(d.amount, c.amount);

      if (settled >= 0.01) {
        transfers.push({
          from: d.name,
          to: c.name,
          amount: Math.round(settled * 100) / 100,
          currency,
        });
      }

      d.amount -= settled;
      c.amount -= settled;
      if (d.amount < 0.01) i++;
      if (c.amount < 0.01) j++;
    }
  }

  return { transfers, balancesByCurrency, totalsByCurrency, allPeople };
}

/**
 * Converts a Czech domestic bank account number (e.g. "123456789/0800" or "19-2000145399/0800")
 * into a valid Czech IBAN (CZkkBBBBPPPPPPAAAAAAAAAA) using official CNB MOD-97 check digits.
 * If a full IBAN (starting with two letters, e.g. CZ...) is already passed, returns it normalized.
 */
export function czechAccountToIban(rawInput: string): {
  iban: string | null;
  displayAccount: string;
  isValid: boolean;
} {
  const trimmed = rawInput.trim();
  if (!trimmed) return { iban: null, displayAccount: '', isValid: false };

  const compact = trimmed.replace(/\s+/g, '').toUpperCase();

  // Already an IBAN (e.g. CZ6508000000192000145399)
  if (/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(compact)) {
    return { iban: compact, displayAccount: trimmed, isValid: true };
  }

  // Czech domestic format: optional prefix (1-6 digits) + '-' + account (1-10 digits) + '/' + bankCode (4 digits)
  const match = compact.match(/^(?:(\d{1,6})-)?(\d{1,10})\/(\d{4})$/);
  if (!match) {
    return { iban: null, displayAccount: trimmed, isValid: false };
  }

  const prefix = (match[1] || '').padStart(6, '0');
  const account = match[2].padStart(10, '0');
  const bankCode = match[3];

  const bban = `${bankCode}${prefix}${account}`; // 20 digits
  // Rearrange for MOD-97: BBAN + "CZ" (12 35) + "00"
  const numericStr = `${bban}123500`;
  let remainder = 0;
  for (let i = 0; i < numericStr.length; i++) {
    remainder = (remainder * 10 + Number(numericStr[i])) % 97;
  }
  const checkDigits = String(98 - remainder).padStart(2, '0');
  const iban = `CZ${checkDigits}${bban}`;

  return {
    iban,
    displayAccount: match[1] ? `${match[1]}-${match[2]}/${bankCode}` : `${match[2]}/${bankCode}`,
    isValid: true,
  };
}

/**
 * Generates a valid Czech / European SPAYD 1.0 payment QR payload.
 * Accepts either a Czech account number (123456789/0800) or an IBAN.
 */
export function buildSpaydPayload(params: {
  iban: string;
  amount: number;
  currency?: string;
  message: string;
}): string {
  const converted = czechAccountToIban(params.iban);
  const cleanAcc = converted.iban || params.iban.replace(/\s+/g, '').toUpperCase();
  const amount = Math.max(0.01, Number(params.amount) || 0).toFixed(2);
  const currency = (params.currency || 'CZK').toUpperCase();
  const safeMsg = params.message
    .replace(/\*/g, ' ')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\w\s.,:-]/g, '')
    .trim()
    .slice(0, 60);

  return `SPD*1.0*ACC:${cleanAcc}*AM:${amount}*CC:${currency}*MSG:${safeMsg || 'Trip'}*`;
}

/**
 * Computes minutes buffer between an ETA Date and a HH:MM departure time on the same day.
 * Positive = minutes to spare before departure; negative = late.
 */
export function computeMinutesBeforeDeparture(eta: Date, hhmm: string): number | null {
  const match = hhmm.match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return null;

  const dep = new Date(eta);
  dep.setHours(h, m, 0, 0);
  return Math.round((dep.getTime() - eta.getTime()) / 60_000);
}
