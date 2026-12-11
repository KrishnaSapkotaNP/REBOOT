// Haazri Hisaab: pure ledger types and wage calculations.
// No React Native imports here, so the maths can be checked on its own.
// All money is stored as integer paise (₹1 = 100 paise).

export type DayType = 'full' | 'half';
export type MoneyKind = 'payment' | 'advance';

export type Job = {
  id: string;
  workerId: string;
  /** Optional until REBOOT household registration exists. */
  householdId: string | null;
  worksite: string;
  contractor: string;
  dailyRatePaise: number;
  /** Optional number of days planned for this job. */
  plannedDays: number | null;
  createdAt: number;
};

/**
 * Entries are never edited in place. A correction is a new entry whose
 * `replacesId` points at the entry it supersedes; `removed` marks a
 * correction that cancels the original. Superseded entries stay visible.
 */
type EntryBase = {
  id: string;
  jobId: string;
  /** Local calendar date, YYYY-MM-DD. */
  date: string;
  createdAt: number;
  replacesId: string | null;
  removed: boolean;
};

/** One live photo taken at the start or end of a shift, with GPS and time captured together. */
export type ShiftCapture = {
  photoUri: string;
  latitude: number;
  longitude: number;
  accuracy: number;
  capturedAt: number;
};

export type AttendanceEntry = EntryBase & {
  dayType: DayType;
  /** Photos from the camera flow. Null for days marked without a shift. */
  start?: ShiftCapture | null;
  end?: ShiftCapture | null;
};

export type MoneyEntry = EntryBase & {
  kind: MoneyKind;
  amountPaise: number;
  /** For a payment: advances it settles. Display only, never subtracted again. */
  settlesAdvanceIds: string[];
};

export type Balance = {
  fullDays: number;
  halfDays: number;
  /** Full days + half days counted as 0.5. */
  daysWorked: number;
  earnedPaise: number;
  paymentsPaise: number;
  advancesPaise: number;
  receivedPaise: number;
  /** Earned minus received, never below zero. */
  owedPaise: number;
  /** Received beyond earnings, kept as credit. */
  creditPaise: number;
};

/** Entries that count: not superseded by a later correction and not removed. */
export function activeEntries<T extends EntryBase>(entries: T[]): T[] {
  const superseded = new Set(entries.map(entry => entry.replacesId).filter(Boolean));
  return entries.filter(entry => !superseded.has(entry.id) && !entry.removed);
}

/** IDs of entries that a later correction has replaced. */
export function supersededIds(entries: EntryBase[]): Set<string> {
  return new Set(entries.map(entry => entry.replacesId).filter((id): id is string => !!id));
}

export function calculateBalance(job: Job, attendance: AttendanceEntry[], money: MoneyEntry[]): Balance {
  const days = activeEntries(attendance.filter(entry => entry.jobId === job.id));
  const cash = activeEntries(money.filter(entry => entry.jobId === job.id));

  const fullDays = days.filter(entry => entry.dayType === 'full').length;
  const halfDays = days.filter(entry => entry.dayType === 'half').length;
  const earnedPaise = fullDays * job.dailyRatePaise + Math.floor(halfDays * job.dailyRatePaise / 2);

  // Each money entry is counted exactly once. A payment that settles an
  // advance only records the link; the advance itself was already counted.
  const paymentsPaise = sum(cash.filter(entry => entry.kind === 'payment').map(entry => entry.amountPaise));
  const advancesPaise = sum(cash.filter(entry => entry.kind === 'advance').map(entry => entry.amountPaise));
  const receivedPaise = paymentsPaise + advancesPaise;

  return {
    fullDays,
    halfDays,
    daysWorked: fullDays + halfDays / 2,
    earnedPaise,
    paymentsPaise,
    advancesPaise,
    receivedPaise,
    owedPaise: Math.max(0, earnedPaise - receivedPaise),
    creditPaise: Math.max(0, receivedPaise - earnedPaise),
  };
}

/** Active advances that no active payment has marked as settled. */
export function openAdvances(jobId: string, money: MoneyEntry[]): MoneyEntry[] {
  const active = activeEntries(money.filter(entry => entry.jobId === jobId));
  const settled = new Set(active.filter(entry => entry.kind === 'payment').flatMap(entry => entry.settlesAdvanceIds));
  return active.filter(entry => entry.kind === 'advance' && !settled.has(entry.id));
}

function sum(values: number[]) {
  return values.reduce((total, value) => total + value, 0);
}

/** Parses "600", "600.50", "1,200" or "₹ 1200" into paise. Returns null when invalid or not positive. */
export function parseRupees(input: string): number | null {
  const cleaned = input.replace(/[₹,\s]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const [whole, fraction = ''] = cleaned.split('.');
  const paise = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  return Number.isSafeInteger(paise) && paise > 0 ? paise : null;
}

/**
 * Takes the first number in a spoken phrase, e.g. "600 rupaye" → "600" or
 * "1,200.50" → "1200.50". Returns '' when no digits were heard; number words
 * such as "chhe sau" are not converted yet.
 */
export function extractNumber(text: string): string {
  const match = text.replace(/,/g, '').match(/\d+(\.\d{1,2})?/);
  return match ? match[0] : '';
}

/** Formats paise as Indian rupees, e.g. 1560000 → "₹15,600". */
export function formatRupees(paise: number): string {
  const sign = paise < 0 ? '-' : '';
  const absolute = Math.abs(paise);
  const rupees = Math.floor(absolute / 100);
  const rest = absolute % 100;
  return `${sign}₹${groupIndian(rupees)}${rest ? `.${String(rest).padStart(2, '0')}` : ''}`;
}

function groupIndian(value: number): string {
  const digits = String(value);
  if (digits.length <= 3) return digits;
  const lastThree = digits.slice(-3);
  const leading = digits.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `${leading},${lastThree}`;
}

export function formatDays(days: number): string {
  return Number.isInteger(days) ? String(days) : days.toFixed(1);
}

/** Local calendar date as YYYY-MM-DD. */
export function toDateKey(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

export function isDateKey(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
}

/** Shifts a YYYY-MM-DD date by whole days, in local time. */
export function addDays(dateKey: string, days: number): string {
  const [year, month, day] = dateKey.split('-').map(Number);
  return toDateKey(new Date(year, month - 1, day + days));
}
