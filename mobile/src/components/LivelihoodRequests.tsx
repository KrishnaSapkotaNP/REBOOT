import { randomUUID } from 'expo-crypto';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import { reliefRequest } from '../services/reliefDesk';
import { Button, styles } from './ui';

const fields = [
  { name: 'occupation', label: 'What work do you do?', example: 'Tailor', max: 80 },
  { name: 'item', label: 'What do you need?', example: 'Sewing machine', max: 120 },
  { name: 'location_text', label: 'Where do you need it?', example: 'Village, ward or nearby landmark', max: 300 },
  { name: 'details', label: 'How will this help you work again?', example: 'My machine was damaged in the flood. I need one to take orders again.', max: 600 },
] as const;

const statusLabels = { submitted: 'Submitted', verified: 'Verified', dispatched: 'Supplies dispatched' } as const;
const empty = { occupation: '', item: '', location_text: '', details: '' };
type Draft = typeof empty;
type LivelihoodRequest = Draft & { id: string; status: keyof typeof statusLabels };

export function LivelihoodRequests({ token }: { token: string }) {
  const [draft, setDraft] = useState<Draft>(empty);
  const [requests, setRequests] = useState<LivelihoodRequest[]>([]);
  const [open, setOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState('');
  const [syncError, setSyncError] = useState('');
  const [loaded, setLoaded] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const requestId = useRef<string | null>(null);
  const pending = useRef(false);
  const revision = useRef(0);

  const refresh = useCallback(async () => {
    const signal = controller.current?.signal;
    if (!signal || pending.current) return;
    const version = ++revision.current;
    try {
      const rows = await reliefRequest<LivelihoodRequest[]>('/livelihood/requests', token, { signal });
      if (signal.aborted || version !== revision.current) return;
      setRequests(rows);
      setLoaded(true);
      setSyncError('');
    } catch (error) {
      if (signal.aborted || version !== revision.current) return;
      setSyncError(error instanceof Error ? error.message : 'Could not refresh requests.');
    }
  }, [token]);

  useEffect(() => {
    const current = new AbortController();
    controller.current = current;
    pending.current = false;
    setSending(false);
    void refresh();
    const timer = setInterval(() => void refresh(), 15_000);
    return () => {
      current.abort();
      clearInterval(timer);
    };
  }, [refresh]);

  async function submit() {
    const signal = controller.current?.signal;
    if (!signal || pending.current || fields.some(field => !draft[field.name].trim())) return;
    requestId.current ??= randomUUID();
    pending.current = true;
    revision.current++;
    setSending(true);
    setNotice('');
    try {
      const saved = await reliefRequest<LivelihoodRequest>('/livelihood/requests', token, {
        method: 'POST', body: { ...draft, id: requestId.current }, signal,
      });
      if (signal.aborted) return;
      requestId.current = null;
      setRequests(previous => [saved, ...previous.filter(row => row.id !== saved.id)]);
      setDraft(empty);
      setOpen(false);
      setLoaded(true);
      setNotice('Request saved. The coordinator can now review it.');
    } catch (error) {
      if (!signal.aborted) setNotice(error instanceof Error ? error.message : 'Could not send the request. You can retry.');
    } finally {
      if (!signal.aborted) {
        pending.current = false;
        setSending(false);
        void refresh();
      }
    }
  }

  return (
    <View style={styles.panel}>
      <Text accessibilityRole="header" style={styles.label}>Get back to work</Text>
      <Text style={styles.secondary}>Request a tool or supplies you need to earn again after a disaster.</Text>
      <Button label={open ? 'Close request form' : 'Request work supplies'} primary onPress={() => setOpen(!open)} disabled={sending} />
      {open && fields.map(field => (
        <View key={field.name} style={{ gap: 6 }}>
          <Text style={styles.label}>{field.label}</Text>
          <TextInput
            accessibilityLabel={field.label}
            placeholder={field.example}
            placeholderTextColor="#afbec2"
            style={[styles.input, field.name === 'details' && styles.message]}
            multiline={field.name === 'details'}
            maxLength={field.max}
            editable={!sending}
            value={draft[field.name]}
            onChangeText={value => setDraft(previous => ({ ...previous, [field.name]: value }))}
          />
        </View>
      ))}
      {open && <Button label={sending ? 'Submitting…' : 'Submit request'} primary onPress={() => void submit()}
        disabled={sending || fields.some(field => !draft[field.name].trim())} />}
      {!!notice && <Text accessibilityLiveRegion="polite" style={styles.secondary}>{notice}</Text>}
      {!!syncError && <Text accessibilityLiveRegion="polite" style={styles.secondary}>{syncError}</Text>}
      <Text accessibilityRole="header" style={styles.label}>My work supply requests</Text>
      {!requests.length && !syncError && <Text style={styles.secondary}>{loaded ? 'No requests yet.' : 'Loading requests…'}</Text>}
      {requests.map(request => (
        <View key={request.id} style={styles.panel}>
          <Text style={styles.label}>{request.item}</Text>
          <Text style={styles.secondary}>{statusLabels[request.status]}</Text>
          <Text style={styles.secondary}>{request.location_text}</Text>
        </View>
      ))}
      <Button label="Refresh work supply requests" onPress={() => void refresh()} disabled={sending} />
    </View>
  );
}
