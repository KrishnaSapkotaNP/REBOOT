import { CLOCK_TOLERANCE_MS, parsePosition, type PositionFix } from '../utils/position';

export const MAX_HOPS = 5;
export const MAX_AGE_MS = 60 * 60 * 1000;
export const MAX_MESSAGE_LENGTH = 300;

export const EMERGENCIES = {
  medical: 'Medical emergency',
  fire: 'Fire',
  flood: 'Flood',
  trapped: 'Trapped or stranded',
  other: 'Other emergency',
} as const;

export type EmergencyCategory = keyof typeof EMERGENCIES;

type RoutingFields = {
  createdAt: number;
  hops: number;
};

export type SosPacket = RoutingFields & {
  id: string;
  message: string;
  position?: PositionFix;
} & (
  | { version: 1; category?: undefined }
  | { version: 2; category: EmergencyCategory }
);

export type VolunteerReceipt = RoutingFields & {
  type: 'reboot-receipt';
  version: 2;
  sosId: string;
};

export type MeshPacket = SosPacket | VolunteerReceipt;

const isId = (value: unknown): value is string =>
  typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);

export function isEmergencyCategory(value: unknown): value is EmergencyCategory {
  return typeof value === 'string' && Object.hasOwn(EMERGENCIES, value);
}

export function isReceipt(packet: MeshPacket): packet is VolunteerReceipt {
  return 'type' in packet && packet.type === 'reboot-receipt';
}

export function isSosPacket(packet: MeshPacket): packet is SosPacket {
  return !isReceipt(packet);
}

export function packetKey(packet: MeshPacket): string {
  return isReceipt(packet) ? `receipt:${packet.sosId}` : `sos:${packet.id}`;
}

export function verifyPacket(value: unknown, now = Date.now()): value is MeshPacket {
  if (!value || typeof value !== 'object') return false;
  const packet = value as Record<string, unknown>;
  const { createdAt, hops } = packet;
  if (
    typeof createdAt !== 'number' || !Number.isSafeInteger(createdAt) ||
    createdAt <= now - MAX_AGE_MS || createdAt > now + CLOCK_TOLERANCE_MS ||
    typeof hops !== 'number' || !Number.isInteger(hops) || hops < 0 || hops > MAX_HOPS
  ) return false;

  if (packet.type === 'reboot-receipt') {
    return packet.version === 2 && isId(packet.sosId);
  }

  const { message } = packet;
  if (!isId(packet.id) || typeof message !== 'string' || !message.trim()) return false;

  if (packet.version === 1) {
    if (message.length > 120 || packet.category !== undefined) return false;
  } else if (
    packet.version !== 2 || !isEmergencyCategory(packet.category) ||
    Array.from(message).length > MAX_MESSAGE_LENGTH
  ) return false;

  if (packet.position !== undefined) {
    const position = parsePosition(packet.position);
    if (
      !position || position.capturedAt < createdAt - 90_000 ||
      position.capturedAt > createdAt + CLOCK_TOLERANCE_MS
    ) return false;
  }
  return true;
}
