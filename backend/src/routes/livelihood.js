import { Router } from 'express';
import { RequestError, requireId, requiredText } from '../services/relief.js';

const table = 'livelihood_requests';
const previousStatus = new Map([['verified', 'submitted'], ['dispatched', 'verified']]);

export function livelihoodRoutes(db) {
  const router = Router();
  router.use(async (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (!db) throw new RequestError(503, 'The livelihood service is unavailable.');
    const token = /^Bearer (\S+)$/i.exec(req.get('authorization') ?? '')?.[1];
    if (!token) throw new RequestError(401, 'Sign in to continue.');
    const user = await db.user(token);
    if (!user) throw new RequestError(401, 'Sign in again to continue.');
    req.requesterId = requireId(user.id);
    next();
  });

  router.get('/requests', async (req, res) => {
    res.json(await db.query(table, { created_by: `eq.${req.requesterId}`, order: 'created_at.desc', limit: 100 }));
  });

  router.post('/requests', async (req, res) => {
    const input = req.body ?? {};
    const row = {
      created_by: req.requesterId,
      id: requireId(input.id),
      occupation: requiredText(input.occupation, 80, 'Type of work'),
      item: requiredText(input.item, 120, 'Tool or supplies'),
      location_text: requiredText(input.location_text, 300, 'Location'),
      details: requiredText(input.details, 600, 'How it helps you return to work'),
    };
    const [created] = await db.query(table, { on_conflict: 'created_by,id' }, {
      method: 'POST', body: row, preference: 'resolution=ignore-duplicates,return=representation',
    });
    if (created) return res.status(201).json(created);

    const [saved] = await db.query(table, {
      created_by: `eq.${row.created_by}`, id: `eq.${row.id}`, limit: 1,
    });
    if (!saved) throw new RequestError(502, 'Could not confirm that your request was saved.');
    const fields = ['occupation', 'item', 'location_text', 'details'];
    if (fields.some(field => row[field] !== saved[field])) throw new RequestError(409, 'This request was already submitted with different details.');
    res.json(saved);
  });

  router.use('/queue', async (req, _res, next) => {
    const [staff] = await db.query('relief_staff', {
      user_id: `eq.${req.requesterId}`, role: 'eq.coordinator', select: 'user_id', limit: 1,
    });
    if (!staff) throw new RequestError(403, 'Coordinator access is required.');
    next();
  });

  router.get('/queue', async (_req, res) => {
    const pending = await db.query(table, {
      status: 'in.(submitted,verified)', order: 'created_at.asc', limit: 100,
    });
    const dispatched = await db.query(table, {
      status: 'eq.dispatched', order: 'updated_at.desc', limit: 30,
    });
    res.json([...pending, ...dispatched]);
  });

  router.patch('/queue/:owner/:id/status', async (req, res) => {
    const status = req.body?.status;
    const previous = previousStatus.get(status);
    if (!previous) throw new RequestError(400, 'Invalid next status.');
    const filters = {
      created_by: `eq.${requireId(req.params.owner)}`, id: `eq.${requireId(req.params.id)}`,
    };
    const [saved] = await db.query(table, { ...filters, status: `eq.${previous}` }, {
      method: 'PATCH', body: { status, updated_at: new Date().toISOString() }, preference: 'return=representation',
    });
    if (saved) return res.json(saved);

    const [current] = await db.query(table, { ...filters, limit: 1 });
    if (!current) throw new RequestError(404, 'Livelihood request not found.');
    if (current.status !== status) throw new RequestError(409, 'Refresh the request before changing its status.');
    res.json(current);
  });

  return router;
}
