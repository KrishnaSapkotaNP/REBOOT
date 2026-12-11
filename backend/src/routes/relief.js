import { Router } from 'express';
import { readCoordinates, readRequest, RequestError, requireId, volunteerDistance } from '../services/relief.js';

export function reliefRoutes(db) {
  const router = Router();
  const updates = { method: 'PATCH', preference: 'return=representation' };
  router.use(async (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (!db) throw new RequestError(503, 'Relief database is not configured.');
    const token = /^Bearer (\S+)$/i.exec(req.get('authorization') ?? '')?.[1];
    if (!token) throw new RequestError(401, 'Sign in to continue.');
    const user = await db.user(token);
    if (!user) throw new RequestError(401, 'Sign in again to continue.');
    const [staff] = await db.query('relief_staff', {
      user_id: `eq.${requireId(user.id)}`, select: 'user_id,role,display_name,location_updated_at', limit: 1,
    });
    if (!staff) throw new RequestError(403, 'This account needs coordinator or volunteer access.');
    req.staff = staff;
    next();
  });

  function coordinator(req) {
    if (req.staff.role !== 'coordinator') throw new RequestError(403, 'Coordinator access is required.');
  }

  async function findRequest(id) {
    const [request] = await db.query('relief_requests', { id: `eq.${id}`, limit: 1 });
    if (!request) throw new RequestError(404, 'Relief request not found.');
    return request;
  }

  router.get('/me', (req, res) => res.json(req.staff));

  router.get('/requests', async (req, res) => {
    const filters = req.staff.role === 'coordinator'
      ? {}
      : { or: `(assigned_to.eq.${req.staff.user_id},created_by.eq.${req.staff.user_id})` };
    res.json(await db.query('relief_requests', { ...filters, order: 'created_at.desc', limit: 100 }));
  });

  router.post('/requests', async (req, res) => {
    const row = await db.createRequest({
      ...readRequest(req.body),
      external_id: requireId(req.body.id),
      source: 'proxy',
      created_by: req.staff.user_id,
    });
    res.status(201).json(row);
  });

  router.put('/location', async (req, res) => {
    if (req.staff.role !== 'volunteer') throw new RequestError(403, 'Volunteer access is required.');
    const { accuracy } = req.body ?? {};
    if (typeof accuracy !== 'number' || !Number.isFinite(accuracy) || accuracy <= 0 || accuracy > 100_000) {
      throw new RequestError(400, 'The device needs to report a GPS accuracy.');
    }
    const [staff] = await db.query('relief_staff', {
      user_id: `eq.${req.staff.user_id}`, select: 'user_id,role,display_name,location_updated_at',
    }, { ...updates, body: { ...readCoordinates(req.body), location_accuracy: accuracy, location_updated_at: new Date().toISOString() } });
    if (!staff) throw new RequestError(409, 'Volunteer access changed. Sign in again.');
    res.json(staff);
  });

  router.patch('/requests/:id/location', async (req, res) => {
    coordinator(req);
    const [row] = await db.query('relief_requests', { id: `eq.${requireId(req.params.id)}`, status: 'eq.reported' }, {
      ...updates, body: { ...readCoordinates(req.body), updated_at: new Date().toISOString() },
    });
    if (!row) throw new RequestError(409, 'Only unassigned requests can have their location updated.');
    res.json(row);
  });

  router.get('/requests/:id/volunteers', async (req, res) => {
    coordinator(req);
    const request = await findRequest(requireId(req.params.id));
    const staff = await db.query('relief_staff', {
      role: 'eq.volunteer', select: 'user_id,display_name,latitude,longitude,location_accuracy,location_updated_at',
    });
    const volunteers = staff.map(volunteer => ({
      id: volunteer.user_id,
      name: volunteer.display_name,
      distance_m: volunteerDistance(request, volunteer),
      accuracy_m: volunteer.location_accuracy,
    }));
    volunteers.sort((a, b) => (a.distance_m ?? Infinity) - (b.distance_m ?? Infinity) || a.name.localeCompare(b.name));
    res.json(volunteers);
  });

  router.patch('/requests/:id/assign', async (req, res) => {
    coordinator(req);
    const id = requireId(req.params.id);
    const volunteerId = requireId(req.body?.volunteer_id);
    const [volunteer] = await db.query('relief_staff', { user_id: `eq.${volunteerId}`, role: 'eq.volunteer', limit: 1 });
    if (!volunteer) throw new RequestError(404, 'Volunteer not found.');
    const [row] = await db.query('relief_requests', { id: `eq.${id}`, status: 'eq.reported' }, {
      ...updates, body: { assigned_to: volunteerId, status: 'assigned', updated_at: new Date().toISOString() },
    });
    if (!row) throw new RequestError(409, 'This request has already been assigned or removed.');
    res.json(row);
  });

  router.patch('/requests/:id/status', async (req, res) => {
    if (req.staff.role !== 'volunteer') throw new RequestError(403, 'Only the assigned volunteer can update progress.');
    const target = req.body?.status;
    if (target !== 'in_progress' && target !== 'resolved') throw new RequestError(400, 'Invalid next status.');
    const previous = target === 'in_progress' ? 'assigned' : 'in_progress';
    const [row] = await db.query('relief_requests', {
      id: `eq.${requireId(req.params.id)}`, assigned_to: `eq.${req.staff.user_id}`, status: `eq.${previous}`,
    }, { ...updates, body: { status: target, updated_at: new Date().toISOString() } });
    if (!row) throw new RequestError(409, 'This request is no longer at that stage or is assigned elsewhere.');
    res.json(row);
  });

  return router;
}

