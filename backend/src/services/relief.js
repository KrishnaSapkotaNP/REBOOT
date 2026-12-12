export const categories = ['medical', 'fire', 'flood', 'trapped', 'shelter', 'food', 'other'];
const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function requireId(value) {
  if (typeof value !== 'string' || !uuid.test(value)) throw new RequestError(400, 'Invalid record ID.');
  return value.toLowerCase();
}

export function requiredText(input, limit, label) {
  const value = typeof input === 'string' ? input.trim() : '';
  if (!value || Array.from(value).length > limit) throw new RequestError(400, `${label} must be 1–${limit} characters.`);
  return value;
}

export function readCoordinates(input) {
  const { latitude, longitude } = input ?? {};
  if (
    typeof latitude !== 'number' || !Number.isFinite(latitude) || Math.abs(latitude) > 90 ||
    typeof longitude !== 'number' || !Number.isFinite(longitude) || Math.abs(longitude) > 180
  ) throw new RequestError(400, 'Enter valid latitude and longitude.');
  return { latitude, longitude };
}

export function readRequest(input) {
  if (!categories.includes(input?.category)) throw new RequestError(400, 'Select a relief category.');
  const coords = input.latitude == null && input.longitude == null ? {} : readCoordinates(input);
  return {
    category: input.category,
    location_text: requiredText(input.location_text, 300, 'Location or landmark'),
    details: requiredText(input.details, 600, 'Request'),
    ...coords,
  };
}

export function volunteerDistance(request, volunteer, now = Date.now()) {
  const age = now - Date.parse(volunteer.location_updated_at);
  if (
    request.latitude == null || volunteer.latitude == null ||
    !Number.isFinite(age) || age < 0 || age > 15 * 60_000
  ) return null;
  const rad = Math.PI / 180;
  const lat = (volunteer.latitude - request.latitude) * rad;
  const lon = (volunteer.longitude - request.longitude) * rad;
  const a = Math.sin(lat / 2) ** 2 + Math.cos(request.latitude * rad) *
    Math.cos(volunteer.latitude * rad) * Math.sin(lon / 2) ** 2;
  return Math.round(12_742_000 * Math.asin(Math.sqrt(Math.min(1, a))));
}

