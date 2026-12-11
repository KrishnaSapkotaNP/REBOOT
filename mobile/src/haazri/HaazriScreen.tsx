import { randomUUID } from 'expo-crypto';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { Button, Screen, styles } from '../components/ui';
import { openHaazriStore, type HaazriStore } from './HaazriStore';
import { JobLedger } from './JobLedger';
import { calculateBalance, extractNumber, formatRupees, parseRupees, type Balance, type Job } from './ledger';
import { SpeakButton } from './SpeakButton';
import { haazriStyles } from './styles';

type JobSummary = { job: Job; balance: Balance };

/** Haazri Hisaab: the worker's own attendance and wage ledger. Works offline and in guest mode. */
export function HaazriScreen({ accountId }: { accountId: string }) {
  const [store, setStore] = useState<HaazriStore>();
  const [jobs, setJobs] = useState<JobSummary[]>([]);
  const [openJobId, setOpenJobId] = useState<string>();
  const [status, setStatus] = useState('Opening your wage diary…');
  const active = useRef(false);

  const refresh = useCallback(async (current: HaazriStore) => {
    const list = await current.listJobs();
    const summaries = await Promise.all(list.map(async job => {
      const [attendance, money] = await Promise.all([current.listAttendance(job.id), current.listMoney(job.id)]);
      return { job, balance: calculateBalance(job, attendance, money) };
    }));
    if (active.current) setJobs(summaries);
  }, []);

  useEffect(() => {
    active.current = true;
    void (async () => {
      try {
        const opened = await openHaazriStore(accountId);
        await refresh(opened);
        if (!active.current) return;
        setStore(opened);
        setStatus('');
      } catch {
        if (active.current) setStatus('Could not open the wage diary on this phone.');
      }
    })();
    return () => { active.current = false; };
  }, [accountId, refresh]);

  const openJob = jobs.find(item => item.job.id === openJobId)?.job;

  if (store && openJob) {
    return (
      <JobLedger
        store={store}
        job={openJob}
        onBack={() => {
          setOpenJobId(undefined);
          void refresh(store).catch(() => setStatus('Could not reload your jobs.'));
        }}
      />
    );
  }

  return (
    <Screen tabbed>
      <Text style={styles.heading}>Haazri Hisaab</Text>
      <Text style={styles.secondary}>
        Your attendance and wage diary. Entries stay on this phone and work without internet.
      </Text>
      {status ? <Text accessibilityLiveRegion="polite" style={styles.secondary}>{status}</Text> : null}

      {jobs.map(({ job, balance }) => (
        <Pressable
          key={job.id}
          accessibilityRole="button"
          accessibilityLabel={`${job.worksite}, ${formatRupees(balance.owedPaise)} still owed`}
          onPress={() => setOpenJobId(job.id)}
          style={({ pressed }) => [styles.panel, pressed && styles.dim]}
        >
          <View style={styles.row}>
            <View style={styles.grow}>
              <Text style={styles.label}>{job.worksite}</Text>
              <Text style={styles.secondary}>{job.contractor} · {formatRupees(job.dailyRatePaise)}/day</Text>
              {job.plannedDays !== null && (
                <Text style={styles.secondary}>
                  {balance.daysWorked} of {job.plannedDays} planned days worked
                </Text>
              )}
            </View>
            <View style={haazriStyles.alignEnd}>
              <Text style={haazriStyles.amount}>{formatRupees(balance.owedPaise)}</Text>
              <Text style={styles.secondary}>{balance.creditPaise ? `${formatRupees(balance.creditPaise)} credit` : 'still owed'}</Text>
            </View>
          </View>
        </Pressable>
      ))}
      {store && !jobs.length && <Text style={styles.secondary}>No jobs yet. Add the first one below.</Text>}

      {store && <AddJob store={store} onAdded={async id => {
        await refresh(store);
        setOpenJobId(id);
      }} />}
    </Screen>
  );
}

function AddJob({ store, onAdded }: { store: HaazriStore; onAdded: (id: string) => Promise<void> }) {
  const [worksite, setWorksite] = useState('');
  const [contractor, setContractor] = useState('');
  const [rate, setRate] = useState('');
  const [days, setDays] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // One ID per job being added, so a double tap or retry cannot create two jobs.
  const pendingId = useRef(randomUUID());

  async function save() {
    if (busy) return;
    const ratePaise = parseRupees(rate);
    const plannedDays = Number(days.trim());
    if (!worksite.trim()) return setError('Enter the worksite.');
    if (!contractor.trim()) return setError('Enter the contractor name.');
    if (!ratePaise) return setError('Enter the agreed daily rate in rupees, for example 600.');
    if (!days.trim()) return setError('Enter the number of planned days, for example 30.');
    if (!Number.isInteger(plannedDays) || plannedDays < 1) {
      return setError('Planned days must be a whole number, for example 30.');
    }
    setBusy(true);
    setError('');
    try {
      const id = pendingId.current;
      await store.addJob({
        id, worksite: worksite.trim(), contractor: contractor.trim(), dailyRatePaise: ratePaise, plannedDays,
      });
      pendingId.current = randomUUID();
      setWorksite('');
      setContractor('');
      setRate('');
      setDays('');
      await onAdded(id);
    } catch {
      setError('Could not save the job. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.panel}>
      <Text style={styles.label}>Add a job</Text>
      <TextInput
        style={styles.input}
        placeholder="Worksite, e.g. Shanti Nagar"
        placeholderTextColor={haazriStyles.placeholder.color}
        value={worksite}
        onChangeText={setWorksite}
        accessibilityLabel="Worksite"
      />
      <SpeakButton label="Speak worksite" onTranscript={setWorksite} />
      <TextInput
        style={styles.input}
        placeholder="Contractor name"
        placeholderTextColor={haazriStyles.placeholder.color}
        value={contractor}
        onChangeText={setContractor}
        accessibilityLabel="Contractor name"
      />
      <TextInput
        style={styles.input}
        placeholder="Agreed daily rate (₹), e.g. 600"
        placeholderTextColor={haazriStyles.placeholder.color}
        value={rate}
        onChangeText={setRate}
        keyboardType="decimal-pad"
        accessibilityLabel="Agreed daily rate in rupees"
      />
      <SpeakButton label="Speak daily rate" onTranscript={text => {
        const number = extractNumber(text);
        if (number) setRate(number);
        else setError('Could not hear a number for the rate. Type it instead.');
      }} />
      <TextInput
        style={styles.input}
        placeholder="Planned days, e.g. 30"
        placeholderTextColor={haazriStyles.placeholder.color}
        value={days}
        onChangeText={setDays}
        keyboardType="number-pad"
        accessibilityLabel="Planned number of days"
      />
      <SpeakButton label="Speak planned days" onTranscript={text => {
        const number = extractNumber(text);
        if (number) setDays(number);
        else setError('Could not hear a number of days. Type it instead.');
      }} />
      {error ?<Text accessibilityLiveRegion="polite" style={haazriStyles.error}>{error}</Text> : null}
      <Button label="Save job" primary onPress={() => void save()} disabled={busy} />
    </View>
  );
}
