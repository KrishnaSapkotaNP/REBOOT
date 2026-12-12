import { Linking } from 'react-native';
import type { SosPacket } from '../mesh/PacketVerifier';

const configuredNumber = process.env.EXPO_PUBLIC_HELPLINE_NUMBER?.trim() ?? '';
export const helplineNumber = /^\+?\d{7,16}$/.test(configuredNumber) ? configuredNumber : undefined;
const endpoint = process.env.EXPO_PUBLIC_RELIEF_API_URL?.trim().replace(/\/$/, '');
export const reliefDeskUrl = endpoint && /^https:\/\//i.test(endpoint) ? endpoint : undefined;
const webEndpoint = process.env.EXPO_PUBLIC_RELIEF_WEB_URL;
export const reliefWebUrl = webEndpoint === undefined
  ? reliefDeskUrl
  : /^https:\/\//i.test(webEndpoint.trim()) ? webEndpoint.trim() : undefined;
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

export class ReliefApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export async function reliefRequest<T>(path: string, token: string, options: {
  method?: 'GET' | 'PATCH' | 'PUT' | 'POST';
  body?: object;
  signal?: AbortSignal;
} = {}): Promise<T> {
  if (!reliefDeskUrl) throw new Error('The relief desk is unavailable.');
  const { method = 'GET', body, signal } = options;
  const response = await fetch(`${reliefDeskUrl}/api/relief${path}`, {
    method,
    signal,
    headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || data === null) {
    throw new ReliefApiError(response.status, data?.error || 'Could not connect to the relief desk.');
  }
  return data as T;
}

export async function forwardProxyReport(packet: SosPacket, token: string) {
  const report = readProxyMessage(packet.message);
  if (!report) throw new Error('The proxy report is unavailable.');
  await reliefRequest('/requests', token, {
    method: 'POST',
    body: { id: packet.id, category: packet.category ?? 'other', ...report },
  });
}
