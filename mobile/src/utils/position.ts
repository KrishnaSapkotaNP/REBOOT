export type PositionFix = {
  latitude: number;
  longitude: number;
  accuracy: number;
  capturedAt: number;
};

export const PEER_POSITION_MAX_AGE_MS = 90_000;
export const CLOCK_TOLERANCE_MS = 60_000;

export function parsePosition(value: unknown): PositionFix | undefined {
  if (!value || typeof value !== 'object') return;
  const { latitude, longitude, accuracy, capturedAt } = value as Partial<PositionFix>;
  if (
    typeof latitude !== 'number' || !Number.isFinite(latitude) || Math.abs(latitude) > 90 ||
    typeof longitude !== 'number' || !Number.isFinite(longitude) || Math.abs(longitude) > 180 ||
    typeof accuracy !== 'number' || !Number.isFinite(accuracy) || accuracy <= 0 || accuracy > 100_000 ||
    typeof capturedAt !== 'number' || !Number.isSafeInteger(capturedAt) || capturedAt <= 0
  ) return;
  return { latitude, longitude, accuracy, capturedAt };
}

export function isRecentPosition(fix: PositionFix, now = Date.now()): boolean {
  return fix.capturedAt > now - PEER_POSITION_MAX_AGE_MS && fix.capturedAt <= now + CLOCK_TOLERANCE_MS;
}

export function distanceMeters(a: PositionFix, b: PositionFix): number {
  const radians = Math.PI / 180;
  const latitude = (b.latitude - a.latitude) * radians;
  const longitude = (b.longitude - a.longitude) * radians;
  const haversine = Math.sin(latitude / 2) ** 2 +
    Math.cos(a.latitude * radians) * Math.cos(b.latitude * radians) * Math.sin(longitude / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(Math.min(1, haversine)));
}

export function formatMeters(meters: number): string {
  return meters >= 1000 ? `${(meters / 1000).toFixed(1)} km` : `${Math.round(meters)} m`;
}

export function formatCoordinates(fix: PositionFix): string {
  return `${fix.latitude.toFixed(5)}, ${fix.longitude.toFixed(5)}`;
}
