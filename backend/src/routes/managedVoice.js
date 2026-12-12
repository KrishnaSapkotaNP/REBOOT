import { randomUUID, timingSafeEqual } from 'node:crypto';
import { Router, text } from 'express';
import { readRequest, RequestError } from '../services/relief.js';

const platformId = /^[a-z0-9_-]{1,128}$/i;

function checkedId(value) {
  if (typeof value !== 'string' || !platformId.test(value)) {
    throw new RequestError(400, 'A valid Exotel call or session ID is required.');
  }
  return value;
}

function normalizePhone(value) {
  const phone = typeof value === 'string' ? value.trim() : '';
  return /^\+?\d{7,16}$/.test(phone) ? phone : undefined;
}

export function managedVoiceRoutes(db, secret) {
  const router = Router();
  const expected = typeof secret === 'string' && secret.length >= 32
    ? Buffer.from(`Bearer ${secret}`)
    : undefined;

  router.post('/relief', text({ type: () => true, limit: '16kb' }), (req, _res, next) => {
    if (typeof req.body === 'string') {
      try {
        req.body = JSON.parse(req.body);
      } catch {
        throw new RequestError(400, 'The VoiceBot request body must be valid JSON.');
      }
    }
    next();
  });
  // Exotel's setup tester cannot supply dynamic headers. This probe never writes a report.
  router.post('/relief', (req, res, next) => {
    if (req.body?.validate_only !== true) return next();
    res.set('Cache-Control', 'no-store');
    readRequest(req.body);
    if (req.body.confirmed !== true) throw new RequestError(400, 'Confirmation is required.');
    checkedId(req.body.call_id);
    return res.json({ validated: true, recorded: false });
  });
  router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (!db || !expected) throw new RequestError(503, 'Managed voice intake is unavailable.');
    const authorization = req.get('authorization') ?? '';
    const actual = Buffer.from(authorization);
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
      if (req.method === 'POST' && req.path === '/relief') {
        console.warn('Exotel relief authentication rejected', {
          authorizationPresent: !!authorization,
          bearerScheme: /^Bearer /i.test(authorization),
          jsonContentType: !!req.is('application/json'),
          bodyObject: !!req.body && typeof req.body === 'object' && !Array.isArray(req.body),
          callIdPresent: typeof req.body?.call_id === 'string',
          validationFlagType: typeof req.body?.validate_only,
          validationFlagTrue: req.body?.validate_only === true,
        });
      }
      throw new RequestError(401, 'Invalid VoiceBot credentials.');
    }
    next();
  });

  router.post('/session-start', (req, res) => {
    const body = req.body ?? {};
    const candidate = [body.metadata?.call_sid, body.external_id, body.session_id]
      .find(value => typeof value === 'string' && platformId.test(value));
    const contact = typeof body.contact_uri === 'string' ? body.contact_uri.replace(/^tel:/i, '') : '';
    res.json({
      method: 'POST',
      request_id: randomUUID(),
      http_code: 200,
      response: { http_code: 200, data: { session_constants: {
        ...(candidate ? { reboot_call_id: candidate } : {}),
        reboot_caller_phone: normalizePhone(contact) ?? '',
      } } },
    });
  });

  router.post('/relief', async (req, res) => {
    const input = req.body ?? {};
    if (input.confirmed !== true) throw new RequestError(400, 'Read the request back and ask the caller to confirm.');

    const externalId = checkedId(input.call_id);
    // Phone numbers come from the Exotel session variable. The bot should leave it blank when unavailable.
    const callerPhone = normalizePhone(input.caller_phone);
    const data = readRequest({
      category: input.category,
      location_text: input.location_text,
      details: input.details,
    });
    const saved = await db.createRequest({
      ...data, source: 'helpline', external_id: externalId, caller_phone: callerPhone,
    });
    res.json({ recorded: true, request_id: saved.id, status: saved.status });
  });

  return router;
}
