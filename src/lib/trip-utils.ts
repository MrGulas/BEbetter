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

export interface TripMetadataEnvelope {
  waypoints: TripWaypoint[];
  packingList: PackingItem[];
  participants: string[];
  photos: TripPhoto[];
  memberIbans: Record<string, string>;
}

export interface TransitDeparture {
  id: string;
  line: string;
  mode: 'bus' | 'train';
  station: string;
  departureTime: string; // HH:MM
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
    packingList: [],
    participants: ['Vanya'],
    photos: [],
    memberIbans: {},
  };

  if (!raw || !raw.trim()) return empty;

  try {
    const parsed = JSON.parse(raw) as unknown;
    // Backward compatibility: plain array of waypoints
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
        packingList: Array.isArray(obj.packingList) ? obj.packingList : [],
        participants:
          Array.isArray(obj.participants) && obj.participants.length > 0
            ? obj.participants
            : ['Vanya'],
        photos: Array.isArray(obj.photos) ? obj.photos : [],
        memberIbans:
          obj.memberIbans && typeof obj.memberIbans === 'object' ? obj.memberIbans : {},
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
        notes: typeof x.notes === 'string' ? x.notes : undefined,
      }));
  } catch {
    return [];
  }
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
 * Generates a valid Czech / European SPAYD 1.0 payment QR payload.
 * Format: SPD*1.0*ACC:${IBAN}*AM:${amount}*CC:${currency}*MSG:${message}*
 */
export function buildSpaydPayload(params: {
  iban: string;
  amount: number;
  currency?: string;
  message: string;
}): string {
  const cleanIban = params.iban.replace(/\s+/g, '').toUpperCase();
  const amount = Math.max(0.01, Number(params.amount) || 0).toFixed(2);
  const currency = (params.currency || 'CZK').toUpperCase();
  // SPAYD disallows '*' and prefers ASCII/simple text <= 60 chars
  const safeMsg = params.message
    .replace(/\*/g, ' ')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\w\s.,:-]/g, '')
    .trim()
    .slice(0, 60);

  return `SPD*1.0*ACC:${cleanIban}*AM:${amount}*CC:${currency}*MSG:${safeMsg || 'Trip'}*`;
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
