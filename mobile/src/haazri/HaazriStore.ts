// Haazri Hisaab on-device storage. Uses its own database file (haazri.db),
// separate from the emergency mesh outbox, and never leaves the phone.
import { randomUUID } from 'expo-crypto';
import { openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';
import type { AttendanceEntry, DayType, Job, MoneyEntry, MoneyKind, ShiftCapture } from './ledger';

export type NewJob = Pick<Job, 'id' | 'worksite' | 'contractor' | 'dailyRatePaise'> & { plannedDays: number };
export type NewMoney = Pick<MoneyEntry, 'id' | 'jobId' | 'date' | 'kind' | 'amountPaise' | 'settlesAdvanceIds' | 'replacesId' | 'removed'>;

export type HaazriStore = {
  workerId: string;
  listJobs(): Promise<Job[]>;
  addJob(job: NewJob): Promise<void>;
  listAttendance(jobId: string): Promise<AttendanceEntry[]>;
  /** Saves one shift with its start and end photos. The id makes a retry or double tap a no-op. */
  saveShift(entry: { id: string; jobId: string; dayType: DayType; start: ShiftCapture; end: ShiftCapture }): Promise<void>;
  /** Marks each date; a date that already has a different day type gets a correction. Safe to retry. */
  markAttendance(jobId: string, dates: string[], dayType: DayType): Promise<number>;
  /** Corrects one attendance entry to another day type, or removes it. */
  correctAttendance(entry: AttendanceEntry, change: DayType | 'remove'): Promise<void>;
  listMoney(jobId: string): Promise<MoneyEntry[]>;
  /** Saves a payment, advance or correction. The caller's id makes a retry or double tap a no-op. */
  saveMoney(entry: NewMoney): Promise<void>;
};

type JobRow = {
  id: string; worker_id: string; household_id: string | null; worksite: string;
  contractor: string; daily_rate_paise: number; planned_days: number | null; created_at: number;
};
type AttendanceRow = {
  id: string; job_id: string; date: string; day_type: string;
  created_at: number; replaces_id: string | null; removed: number;
  start_uri: string | null; start_lat: number | null; start_lng: number | null;
  start_accuracy: number | null; start_at: number | null;
  end_uri: string | null; end_lat: number | null; end_lng: number | null;
  end_accuracy: number | null; end_at: number | null;
};

const CAPTURE_COLUMNS = [
  ['start_uri', 'TEXT'], ['start_lat', 'REAL'], ['start_lng', 'REAL'], ['start_accuracy', 'REAL'], ['start_at', 'INTEGER'],
  ['end_uri', 'TEXT'], ['end_lat', 'REAL'], ['end_lng', 'REAL'], ['end_accuracy', 'REAL'], ['end_at', 'INTEGER'],
] as const;
type MoneyRow = {
  id: string; job_id: string; date: string; kind: string; amount_paise: number;
  settles_json: string | null; created_at: number; replaces_id: string | null; removed: number;
};

let database: Promise<SQLiteDatabase> | undefined;

function openDatabase() {
  database ??= (async () => {
    const db = await openDatabaseAsync('haazri.db');
    await db.execAsync(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS meta (
        key TEXT PRIMARY KEY NOT NULL,
        value TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS jobs (
        id TEXT PRIMARY KEY NOT NULL,
        worker_id TEXT NOT NULL,
        household_id TEXT,
        worksite TEXT NOT NULL,
        contractor TEXT NOT NULL,
        daily_rate_paise INTEGER NOT NULL CHECK (daily_rate_paise > 0),
        created_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS attendance (
        id TEXT PRIMARY KEY NOT NULL,
        job_id TEXT NOT NULL REFERENCES jobs(id),
        date TEXT NOT NULL,
        day_type TEXT NOT NULL CHECK (day_type IN ('full', 'half')),
        created_at INTEGER NOT NULL,
        replaces_id TEXT,
        removed INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX IF NOT EXISTS attendance_job ON attendance(job_id, date);
      CREATE TABLE IF NOT EXISTS money (
        id TEXT PRIMARY KEY NOT NULL,
        job_id TEXT NOT NULL REFERENCES jobs(id),
        date TEXT NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN ('payment', 'advance')),
        amount_paise INTEGER NOT NULL CHECK (amount_paise >= 0),
        settles_json TEXT,
        created_at INTEGER NOT NULL,
        replaces_id TEXT,
        removed INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX IF NOT EXISTS money_job ON money(job_id, date);
    `);
    // Databases created before planned_days existed need the column added once.
    const columns = await db.getAllAsync<{ name: string }>('PRAGMA table_info(jobs)');
    if (!columns.some(column => column.name === 'planned_days')) {
      await db.execAsync('ALTER TABLE jobs ADD COLUMN planned_days INTEGER');
    }
    // Shift photos and GPS were added after the first release; add missing columns once.
    const attendanceColumns = await db.getAllAsync<{ name: string }>('PRAGMA table_info(attendance)');
    for (const [name, type] of CAPTURE_COLUMNS) {
      if (!attendanceColumns.some(column => column.name === name)) {
        await db.execAsync(`ALTER TABLE attendance ADD COLUMN ${name} ${type}`);
      }
    }
    return db;
  })().catch(error => {
    database = undefined;
    throw error;
  });
  return database;
}

/** Opens the ledger for one REBOOT account ('demo' in guest mode). */
export async function openHaazriStore(accountId: string): Promise<HaazriStore> {
  const db = await openDatabase();
  const key = `worker:${accountId}`;
  await db.runAsync('INSERT OR IGNORE INTO meta (key, value) VALUES (?, ?)', key, randomUUID());
  const worker = await db.getFirstAsync<{ value: string }>('SELECT value FROM meta WHERE key = ?', key);
  if (!worker) throw new Error('Could not create the worker ID.');
  const workerId = worker.value;

  return {
    workerId,

    async listJobs() {
      const rows = await db.getAllAsync<JobRow>(
        'SELECT * FROM jobs WHERE worker_id = ? ORDER BY created_at DESC', workerId,
      );
      return rows.map(row => ({
        id: row.id,
        workerId: row.worker_id,
        householdId: row.household_id,
        worksite: row.worksite,
        contractor: row.contractor,
        dailyRatePaise: row.daily_rate_paise,
        plannedDays: row.planned_days,
        createdAt: row.created_at,
      }));
    },

    async addJob(job) {
      await db.runAsync(
        `INSERT OR IGNORE INTO jobs (id, worker_id, household_id, worksite, contractor, daily_rate_paise, planned_days, created_at)
         VALUES (?, ?, NULL, ?, ?, ?, ?, ?)`,
        job.id, workerId, job.worksite, job.contractor, job.dailyRatePaise, job.plannedDays, Date.now(),
      );
    },

    async listAttendance(jobId) {
      const rows = await db.getAllAsync<AttendanceRow>(
        'SELECT * FROM attendance WHERE job_id = ? ORDER BY date DESC, created_at DESC', jobId,
      );
      return rows.map(readAttendance);
    },

    async saveShift(entry) {
      await db.runAsync(
        `INSERT OR IGNORE INTO attendance (
           id, job_id, date, day_type, created_at, replaces_id, removed,
           start_uri, start_lat, start_lng, start_accuracy, start_at,
           end_uri, end_lat, end_lng, end_accuracy, end_at
         ) VALUES (?, ?, ?, ?, ?, NULL, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        entry.id, entry.jobId, dateKeyOf(entry.start.capturedAt), entry.dayType, Date.now(),
        entry.start.photoUri, entry.start.latitude, entry.start.longitude, entry.start.accuracy, entry.start.capturedAt,
        entry.end.photoUri, entry.end.latitude, entry.end.longitude, entry.end.accuracy, entry.end.capturedAt,
      );
    },

    async markAttendance(jobId, dates, dayType) {
      let saved = 0;
      await db.withExclusiveTransactionAsync(async transaction => {
        for (const date of dates) {
          const current = await transaction.getFirstAsync<AttendanceRow>(
            `SELECT * FROM attendance a
             WHERE a.job_id = ? AND a.date = ? AND a.removed = 0
               AND NOT EXISTS (SELECT 1 FROM attendance b WHERE b.replaces_id = a.id)
             ORDER BY a.created_at DESC LIMIT 1`,
            jobId, date,
          );
          if (current?.day_type === dayType) continue;
          await transaction.runAsync(
            `INSERT INTO attendance (id, job_id, date, day_type, created_at, replaces_id, removed)
             VALUES (?, ?, ?, ?, ?, ?, 0)`,
            randomUUID(), jobId, date, dayType, Date.now(), current?.id ?? null,
          );
          saved += 1;
        }
      });
      return saved;
    },

    async correctAttendance(entry, change) {
      await db.withExclusiveTransactionAsync(async transaction => {
        const replaced = await transaction.getFirstAsync('SELECT 1 FROM attendance WHERE replaces_id = ?', entry.id);
        if (replaced) return; // Already corrected; a double tap must not add a second correction.
        // A correction keeps the original shift photos so the evidence is not lost.
        await transaction.runAsync(
          `INSERT INTO attendance (
             id, job_id, date, day_type, created_at, replaces_id, removed,
             start_uri, start_lat, start_lng, start_accuracy, start_at,
             end_uri, end_lat, end_lng, end_accuracy, end_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          randomUUID(), entry.jobId, entry.date, change === 'remove' ? entry.dayType : change,
          Date.now(), entry.id, change === 'remove' ? 1 : 0,
          entry.start?.photoUri ?? null, entry.start?.latitude ?? null, entry.start?.longitude ?? null,
          entry.start?.accuracy ?? null, entry.start?.capturedAt ?? null,
          entry.end?.photoUri ?? null, entry.end?.latitude ?? null, entry.end?.longitude ?? null,
          entry.end?.accuracy ?? null, entry.end?.capturedAt ?? null,
        );
      });
    },

    async listMoney(jobId) {
      const rows = await db.getAllAsync<MoneyRow>(
        'SELECT * FROM money WHERE job_id = ? ORDER BY date DESC, created_at DESC', jobId,
      );
      return rows.map(readMoney);
    },

    async saveMoney(entry) {
      await db.withExclusiveTransactionAsync(async transaction => {
        if (entry.replacesId) {
          const replaced = await transaction.getFirstAsync(
            'SELECT 1 FROM money WHERE replaces_id = ? AND id <> ?', entry.replacesId, entry.id,
          );
          if (replaced) throw new Error('This entry was already corrected.');
        }
        await transaction.runAsync(
          `INSERT OR IGNORE INTO money (id, job_id, date, kind, amount_paise, settles_json, created_at, replaces_id, removed)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          entry.id, entry.jobId, entry.date, entry.kind, entry.amountPaise,
          JSON.stringify(entry.settlesAdvanceIds), Date.now(), entry.replacesId, entry.removed ? 1 : 0,
        );
      });
    },
  };
}

function readAttendance(row: AttendanceRow): AttendanceEntry {
  return {
    id: row.id,
    jobId: row.job_id,
    date: row.date,
    dayType: row.day_type === 'half' ? 'half' : 'full',
    createdAt: row.created_at,
    replacesId: row.replaces_id,
    removed: row.removed === 1,
    start: readCapture(row.start_uri, row.start_lat, row.start_lng, row.start_accuracy, row.start_at),
    end: readCapture(row.end_uri, row.end_lat, row.end_lng, row.end_accuracy, row.end_at),
  };
}

function readCapture(
  photoUri: string | null, latitude: number | null, longitude: number | null,
  accuracy: number | null, capturedAt: number | null,
): ShiftCapture | null {
  if (!photoUri || latitude === null || longitude === null || accuracy === null || capturedAt === null) return null;
  return { photoUri, latitude, longitude, accuracy, capturedAt };
}

function dateKeyOf(timestamp: number): string {
  const date = new Date(timestamp);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

function readMoney(row: MoneyRow): MoneyEntry {
  let settles: string[] = [];
  try {
    const parsed: unknown = JSON.parse(row.settles_json ?? '[]');
    if (Array.isArray(parsed)) settles = parsed.filter((id): id is string => typeof id === 'string');
  } catch { /* Keep the entry; the link is display only. */ }
  return {
    id: row.id,
    jobId: row.job_id,
    date: row.date,
    kind: (row.kind === 'advance' ? 'advance' : 'payment') as MoneyKind,
    amountPaise: row.amount_paise,
    settlesAdvanceIds: settles,
    createdAt: row.created_at,
    replacesId: row.replaces_id,
    removed: row.removed === 1,
  };
}
