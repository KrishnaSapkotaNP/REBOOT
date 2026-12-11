import { openDatabaseAsync } from 'expo-sqlite';
import { parsePosition } from '../utils/position';
import type { PacketStore } from './MeshManager';
import {
  isEmergencyCategory, isReceipt, packetKey, type MeshPacket, type SosPacket, type VolunteerReceipt,
} from './PacketVerifier';

type PacketRow = Omit<SosPacket, 'position' | 'category'> & {
  category: string | null;
  position_json: string | null;
};

function readSos({ position_json, category, ...row }: PacketRow): SosPacket | undefined {
  let position;
  if (position_json) {
    try { position = parsePosition(JSON.parse(position_json)); } catch { /* Keep the message. */ }
  }
  if (row.version === 1) return { ...row, version: 1, position };
  if (isEmergencyCategory(category)) return { ...row, version: 2, category, position };
}

export async function openMessageStore(accountId: string): Promise<PacketStore> {
  const device = await openStore('reboot.db');
  if (accountId === 'demo') return device;

  const account = await openStore(`reboot-${accountId}.db`);
  return {
    async save(packet) {
      return await device.has(packet) ? device.save(packet) : account.save(packet);
    },
    async list() {
      const [devicePackets, accountPackets] = await Promise.all([device.list(), account.list()]);
      const byId = new Map<string, MeshPacket>();
      for (const packet of [...devicePackets, ...accountPackets]) {
        const key = packetKey(packet);
        const existing = byId.get(key);
        if (!existing || packet.hops < existing.hops) byId.set(key, packet);
      }
      return [...byId.values()].sort((a, b) => b.createdAt - a.createdAt);
    },
  };
}

async function openStore(filename: string): Promise<PacketStore & { has(packet: MeshPacket): Promise<boolean> }> {
  const db = await openDatabaseAsync(filename);
  try {
    await db.withExclusiveTransactionAsync(async (transaction) => {
      await transaction.execAsync(`
        CREATE TABLE IF NOT EXISTS sos_packets (
          id TEXT PRIMARY KEY NOT NULL,
          version INTEGER NOT NULL,
          createdAt INTEGER NOT NULL,
          message TEXT NOT NULL,
          hops INTEGER NOT NULL,
          position_json TEXT,
          category TEXT
        );
        CREATE TABLE IF NOT EXISTS sos_receipts (
          sosId TEXT PRIMARY KEY NOT NULL,
          createdAt INTEGER NOT NULL,
          hops INTEGER NOT NULL
        );
      `);
      const columns = await transaction.getAllAsync<{ name: string }>('PRAGMA table_info(sos_packets)');
      if (!columns.some(column => column.name === 'position_json')) {
        await transaction.execAsync('ALTER TABLE sos_packets ADD COLUMN position_json TEXT');
      }
      if (!columns.some(column => column.name === 'category')) {
        await transaction.execAsync('ALTER TABLE sos_packets ADD COLUMN category TEXT');
      }
    });
  } catch (error) {
    await db.closeAsync();
    throw error;
  }

  return {
    async has(packet) {
      const row = isReceipt(packet)
        ? await db.getFirstAsync('SELECT 1 FROM sos_receipts WHERE sosId = ?', packet.sosId)
        : await db.getFirstAsync('SELECT 1 FROM sos_packets WHERE id = ?', packet.id);
      return row !== null;
    },
    async save(packet) {
      if (isReceipt(packet)) {
        const result = await db.runAsync(
          `INSERT INTO sos_receipts (sosId, createdAt, hops) VALUES (?, ?, ?)
           ON CONFLICT (sosId) DO UPDATE SET createdAt = excluded.createdAt, hops = excluded.hops
           WHERE excluded.hops < sos_receipts.hops`,
          packet.sosId, packet.createdAt, packet.hops,
        );
        return result.changes === 1;
      }

      const result = await db.runAsync(
        `INSERT INTO sos_packets (id, version, createdAt, message, hops, position_json, category)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET hops = excluded.hops
         WHERE excluded.hops < sos_packets.hops`,
        packet.id, packet.version, packet.createdAt, packet.message, packet.hops,
        packet.position ? JSON.stringify(packet.position) : null, packet.category ?? null,
      );
      return result.changes === 1;
    },
    async list() {
      const [rows, receipts] = await Promise.all([
        db.getAllAsync<PacketRow>('SELECT * FROM sos_packets'),
        db.getAllAsync<Omit<VolunteerReceipt, 'type' | 'version'>>(
          'SELECT sosId, createdAt, hops FROM sos_receipts',
        ),
      ]);
      const packets: MeshPacket[] = receipts.map(receipt => ({
        ...receipt, type: 'reboot-receipt', version: 2,
      }));
      for (const row of rows) {
        const packet = readSos(row);
        if (packet) packets.push(packet);
      }
      return packets.sort((a, b) => b.createdAt - a.createdAt);
    },
  };
}
