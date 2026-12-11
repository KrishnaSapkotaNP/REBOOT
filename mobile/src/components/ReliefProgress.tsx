import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { reliefDeskUrl } from '../services/reliefDesk';
import { styles } from './ui';

const labels = {
  reported: 'Reported',
  assigned: 'Assigned',
  in_progress: 'In progress',
  resolved: 'Resolved',
} as const;

type ReliefRequest = {
  id: string;
  status: keyof typeof labels;
  location_text: string;
  details: string;
};

export function ReliefProgress({ token }: { token: string }) {
  const [requests, setRequests] = useState<ReliefRequest[]>([]);
  const [status, setStatus] = useState('Opening the relief desk…');

  useEffect(() => {
    const controller = new AbortController();
    let busy = false;
    async function refresh() {
      if (busy || !reliefDeskUrl) return;
      busy = true;
      try {
        const response = await fetch(`${reliefDeskUrl}/api/relief/requests`, {
          headers: { Authorization: `Bearer ${token}` }, signal: controller.signal,
        });
        if (!response.ok) {
          const body = await response.json().catch(() => ({}));
          throw new Error(body.error || 'Could not connect to the relief desk.');
        }
        const data: ReliefRequest[] = await response.json();
        if (controller.signal.aborted) return;
        setRequests(data);
        setStatus(data.length ? '' : 'No relief desk requests yet.');
      } catch (error) {
        if (!controller.signal.aborted) {
          setRequests([]);
          setStatus(error instanceof Error ? error.message : 'Could not connect to the relief desk.');
        }
      } finally {
        busy = false;
      }
    }
    void refresh();
    const timer = setInterval(() => void refresh(), 15_000);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [token]);

  return (
    <View style={styles.panel}>
      <Text accessibilityRole="header" style={styles.label}>Relief desk progress</Text>
      {!!status && <Text accessibilityLiveRegion="polite" style={styles.secondary}>{status}</Text>}
      {requests.map(request => (
        <View key={request.id} style={{ gap: 3 }}>
          <Text style={styles.label}>{labels[request.status]} · {request.location_text}</Text>
          <Text style={styles.secondary}>{request.details}</Text>
        </View>
      ))}
    </View>
  );
}

