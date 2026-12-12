import { useCallback, useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { requestLocation } from '../services/deviceLocation';
import { ReliefApiError, reliefRequest } from '../services/reliefDesk';
import { Button, styles } from './ui';

const labels = {
  reported: 'Reported',
  assigned: 'Assigned',
  in_progress: 'In progress',
  resolved: 'Resolved',
} as const;

const nextStep = {
  assigned: { status: 'in_progress', label: 'Start helping' },
  in_progress: { status: 'resolved', label: 'Mark resolved' },
} as const;

type Staff = {
  user_id: string;
  role: 'coordinator' | 'volunteer';
};

type ReliefRequest = {
  id: string;
  status: keyof typeof labels;
  location_text: string;
  details: string;
  assigned_to: string | null;
};

type Connection = {
  controller: AbortController;
  busy: boolean;
};

export function ReliefProgress({ token }: { token: string }) {
  const [staff, setStaff] = useState<Staff>();
  const [requests, setRequests] = useState<ReliefRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [action, setAction] = useState('');
  const [actionStatus, setActionStatus] = useState('');
  const [syncError, setSyncError] = useState('');
  const [staffOnly, setStaffOnly] = useState(false);
  const connection = useRef<Connection | null>(null);

  const refresh = useCallback(async () => {
    const current = connection.current;
    if (!current || current.busy) return;
    const { signal } = current.controller;
    current.busy = true;
    setLoading(true);
    try {
      const [profile, rows] = await Promise.all([
        reliefRequest<Staff>('/me', token, { signal }),
        reliefRequest<ReliefRequest[]>('/requests', token, { signal }),
      ]);
      if (signal.aborted) return;
      setStaff(profile);
      setStaffOnly(false);
      setRequests(rows);
      setSyncError('');
    } catch (error) {
      if (signal.aborted) return;
      if (error instanceof ReliefApiError && (error.status === 401 || error.status === 403)) {
        setStaff(undefined);
        setStaffOnly(error.status === 403);
        setRequests([]);
      }
      setSyncError(error instanceof Error ? error.message : 'Could not sync relief requests.');
    } finally {
      current.busy = false;
      if (!signal.aborted) setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    const controller = new AbortController();
    connection.current = { controller, busy: false };
    setAction('');
    void refresh();
    const timer = setInterval(() => void refresh(), 15_000);
    return () => {
      connection.current = null;
      controller.abort();
      clearInterval(timer);
    };
  }, [refresh]);

  async function run(label: string, update: (signal: AbortSignal) => Promise<string>) {
    const current = connection.current;
    if (!current || current.busy) return;
    current.busy = true;
    const { signal } = current.controller;
    setAction(label);
    setActionStatus('');
    try {
      const message = await update(signal);
      if (!signal.aborted) setActionStatus(message);
    } catch (error) {
      if (!signal.aborted) setActionStatus(error instanceof Error ? error.message : 'Could not update the relief desk.');
    } finally {
      current.busy = false;
      if (!signal.aborted) setAction('');
    }
  }

  function updateProgress(request: ReliefRequest, status: 'in_progress' | 'resolved') {
    void run('Saving progress…', async signal => {
      const saved = await reliefRequest<ReliefRequest>(`/requests/${request.id}/status`, token, {
        method: 'PATCH', body: { status }, signal,
      });
      if (!signal.aborted) setRequests(previous => previous.map(row => row.id === saved.id ? saved : row));
      return `Progress saved. ${labels[saved.status]}.`;
    });
  }

  function shareLocation() {
    void run('Getting your location…', async signal => {
      const { latitude, longitude, accuracy } = await requestLocation();
      if (signal.aborted) return '';
      await reliefRequest('/location', token, { method: 'PUT', body: { latitude, longitude, accuracy }, signal });
      return 'Location shared with the relief desk for volunteer matching for 15 minutes.';
    });
  }

  const isVolunteer = staff?.role === 'volunteer';
  const busy = loading || !!action;
  const assignedRequests = isVolunteer ? requests.filter(row => row.assigned_to === staff.user_id) : [];
  const otherRequests = isVolunteer ? requests.filter(row => row.assigned_to !== staff.user_id) : requests;

  function renderRequest(request: ReliefRequest, assigned = false) {
    const step = assigned && (request.status === 'assigned' || request.status === 'in_progress')
      ? nextStep[request.status] : undefined;
    return (
      <View key={request.id} style={styles.panel}>
        <Text style={styles.label}>{request.location_text}</Text>
        <Text style={styles.secondary}>{labels[request.status]} · {request.details}</Text>
        {step && <Button label={step.label} primary onPress={() => updateProgress(request, step.status)} disabled={busy || !!syncError} />}
      </View>
    );
  }

  if (staffOnly) return null;

  return (
    <View style={styles.panel}>
      <Text accessibilityRole="header" style={styles.label}>{isVolunteer ? 'My volunteer assignments' : 'Relief desk progress'}</Text>
      {!staff && loading && <Text style={styles.secondary}>Checking relief desk access…</Text>}
      {syncError ? <Text accessibilityLiveRegion="polite" style={styles.secondary}>{syncError}</Text> : null}
      {action || actionStatus ? <Text accessibilityLiveRegion="polite" style={styles.secondary}>{action || actionStatus}</Text> : null}
      <Button label="Refresh requests" onPress={() => void refresh()} disabled={busy} />
      {isVolunteer && <Button label="Share my location with the desk" onPress={shareLocation} disabled={busy || !!syncError} />}
      {isVolunteer && !assignedRequests.length && !syncError && <Text style={styles.secondary}>No assignments yet.</Text>}
      {assignedRequests.map(request => renderRequest(request, true))}
      {isVolunteer && !!otherRequests.length && <Text accessibilityRole="header" style={styles.label}>My submitted reports</Text>}
      {!isVolunteer && staff && !requests.length && !syncError && <Text style={styles.secondary}>No relief desk requests yet.</Text>}
      {otherRequests.map(request => renderRequest(request))}
    </View>
  );
}
