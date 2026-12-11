import { Linking } from 'react-native';
import type { SosPacket } from '../mesh/PacketVerifier';

const configuredNumber = process.env.EXPO_PUBLIC_HELPLINE_NUMBER?.trim() ?? '';
export const helplineNumber = /^\+?\d{7,16}$/.test(configuredNumber) ? configuredNumber : undefined;
const endpoint = process.env.EXPO_PUBLIC_RELIEF_API_URL?.trim().replace(/\/$/, '');
export const reliefDeskUrl = endpoint && /^https:\/\//i.test(endpoint) ? endpoint : undefined;
const prefix = 'Proxy report\nLocation: ';

export function makeProxyMessage(location: string, details: string) {
  return `${prefix}${location.trim().replace(/\s+/g, ' ')}\n${details.trim()}`;
}

export function readProxyMessage(message: string) {
  if (!message.startsWith(prefix)) return undefined;
  const split = message.indexOf('\n', prefix.length);
  if (split === -1) return undefined;
  const location = message.slice(prefix.length, split).trim();
  const details = message.slice(split + 1).trim();
  return location && details ? { location_text: location, details } : undefined;
}

export async function callHelpline() {
  if (!helplineNumber) throw new Error('The REBOOT helpline number has not been configured.');
  await Linking.openURL(`tel:${helplineNumber}`);
}

export async function forwardProxyReport(packet: SosPacket, token: string) {
  const report = readProxyMessage(packet.message);
  if (!reliefDeskUrl || !report) throw new Error('The relief desk or proxy report is unavailable.');
  const response = await fetch(`${reliefDeskUrl}/api/relief/requests`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: packet.id, category: packet.category ?? 'other', ...report }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Could not send the report to the relief desk.');
}

