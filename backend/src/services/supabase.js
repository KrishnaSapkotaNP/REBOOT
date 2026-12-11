import { RequestError } from './relief.js';

export function openSupabase({ url, publishableKey, serviceKey }) {
  const base = url?.replace(/\/$/, '');
  if (!base || !publishableKey || !serviceKey) return undefined;

  async function query(table, params, { method = 'GET', body, preference } = {}) {
    const target = new URL(`${base}/rest/v1/${table}`);
    target.search = new URLSearchParams(params).toString();
    const response = await fetch(target, {
      method,
      headers: {
        apikey: serviceKey,
        ...(serviceKey.startsWith('eyJ') ? { Authorization: `Bearer ${serviceKey}` } : {}),
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(preference ? { Prefer: preference } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      console.error('Supabase request failed', response.status, table);
      throw new RequestError(502, 'Could not reach the relief database.');
    }
    const result = await response.text();
    return result ? JSON.parse(result) : [];
  }

  async function createRequest(payload) {
    const [row] = await query('relief_requests', { on_conflict: 'source,external_id' }, {
      method: 'POST', body: payload, preference: 'resolution=ignore-duplicates,return=representation',
    });
    if (row) return row;
    const [saved] = await query('relief_requests', {
      source: `eq.${payload.source}`, external_id: `eq.${payload.external_id}`, limit: 1,
    });
    if (!saved) throw new RequestError(502, 'Could not confirm that the request was saved.');
    if (payload.source === 'proxy' && saved.created_by !== payload.created_by) {
      throw new RequestError(409, 'That report ID is already in use.');
    }
    return saved;
  }

  async function user(token) {
    const response = await fetch(`${base}/auth/v1/user`, {
      headers: { apikey: publishableKey, Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(10_000),
    });
    if (response.status === 401 || response.status === 403) return null;
    if (!response.ok) throw new RequestError(502, 'Sign-in service unavailable.');
    return response.json();
  }

  return { query, user, createRequest };
}

