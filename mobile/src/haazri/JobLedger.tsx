import { randomUUID } from 'expo-crypto';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Image, Text, TextInput, View } from 'react-native';
import { Button, Screen, styles } from '../components/ui';
import type { HaazriStore } from './HaazriStore';
import { SpeakButton } from './SpeakButton';
import {
  addDays, calculateBalance, extractNumber, formatDays, formatRupees, isDateKey, openAdvances, parseRupees,
  supersededIds, toDateKey, type AttendanceEntry, type DayType, type Job, type MoneyEntry, type MoneyKind, type ShiftCapture,
} from './ledger';
import { haazriStyles } from './styles';
import { describeCapture, ShiftCamera } from './ShiftCamera';

type Draft = { stage: 'idle' | 'start' | 'end' | 'review'; start?: ShiftCapture; end?: ShiftCapture };

const MAX_DAYS_AT_ONCE = 62;

export function JobLedger({ store, job, onBack }: { store: HaazriStore; job: Job; onBack: () => void }) {
  const [attendance, setAttendance] = useState<AttendanceEntry[]>([]);
  const [money, setMoney] = useState<MoneyEntry[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [status, setStatus] = useState('');
  const [correcting, setCorrecting] = useState<MoneyEntry>();
  const active = useRef(false);

  const refresh = useCallback(async () => {
    const [days, cash] = await Promise.all([store.listAttendance(job.id), store.listMoney(job.id)]);
    if (!active.current) return;
    setAttendance(days);
    setMoney(cash);
    setLoaded(true);
  }, [store, job.id]);

  useEffect(() => {
    active.current = true;
    void refresh().catch(() => setStatus('Could not open this job’s entries.'));
    return () => { active.current = false; };
  }, [refresh]);

  const balance = calculateBalance(job, attendance, money);
  const replacedDays = supersededIds(attendance);
  const replacedMoney = supersededIds(money);
  const byId = new Map(money.map(entry => [entry.id, entry]));
  const attendanceById = new Map(attendance.map(entry => [entry.id, entry]));
  const [draft, setDraft] = useState<Draft>({ stage: 'idle' });
  const shiftId = useRef(randomUUID());

  async function saveShift(dayType: DayType) {
    if (!draft.start || !draft.end) return;
    const start = draft.start;
    const end = draft.end;
    await run(async () => {
      await store.saveShift({ id: shiftId.current, jobId: job.id, dayType, start, end });
      shiftId.current = randomUUID();
      setDraft({ stage: 'idle' });
      setStatus(`Shift saved as ${dayType === 'full' ? 'full day' : 'half day'}, with both photos and GPS.`);
    }, 'Could not save the shift.');
  }

  if (draft.stage === 'start' || draft.stage === 'end') {
    return (
      <ShiftCamera
        title={draft.stage === 'start' ? 'Start of shift: take site photo' : 'End of shift: take site photo'}
        stampLabel={draft.stage === 'start' ? 'Shift start' : 'Shift end'}
        site={job.worksite}
        onCaptured={capture => setDraft(current => {
          if (current.stage === 'start') {
            // Retaking the start keeps the end photo, if there is one, and goes back to review.
            return current.end ? { stage: 'review', start: capture, end: current.end } : { stage: 'idle', start: capture };
          }
          return { stage: 'review', start: current.start, end: capture };
        })}
        onCancel={() => setDraft(current => ({ ...current, stage: current.end ? 'review' : 'idle' }))}
      />
    );
  }

  async function run(action: () => Promise<void>, failure: string) {
    try {
      await action();
      await refresh();
    } catch (error) {
      setStatus(error instanceof Error && error.message ? error.message : failure);
    }
  }

  function correctDay(entry: AttendanceEntry) {
    const other: DayType = entry.dayType === 'full' ? 'half' : 'full';
    void run(async () => {
      await store.correctAttendance(entry, other);
      setStatus(`${entry.date} changed to ${other === 'full' ? 'full day' : 'half day'}. The earlier entry is kept below.`);
    }, 'Could not save the correction.');
  }

  function removeDay(entry: AttendanceEntry) {
    Alert.alert('Remove this day?', `${entry.date}, ${entry.dayType === 'full' ? 'full day' : 'half day'}. The entry stays in history, marked removed.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove', style: 'destructive', onPress: () => void run(async () => {
          await store.correctAttendance(entry, 'remove');
          setStatus(`${entry.date} removed from the total.`);
        }, 'Could not remove the day.'),
      },
    ]);
  }

  function removeMoney(entry: MoneyEntry) {
    Alert.alert('Remove this entry?', `${kindLabel(entry.kind)} of ${formatRupees(entry.amountPaise)} on ${entry.date}. It stays in history, marked removed.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove', style: 'destructive', onPress: () => void run(async () => {
          await store.saveMoney({ ...entry, id: randomUUID(), replacesId: entry.id, removed: true });
          setStatus(`${kindLabel(entry.kind)} of ${formatRupees(entry.amountPaise)} removed from the total.`);
        }, 'Could not remove the entry.'),
      },
    ]);
  }

  return (
    <Screen tabbed>
      <View style={styles.row}>
        <View style={styles.grow}>
          <Text style={styles.heading}>{job.worksite}</Text>
          <Text style={styles.secondary}>{job.contractor} · {formatRupees(job.dailyRatePaise)}/day</Text>
        </View>
        <Button label="All jobs" onPress={onBack} />
      </View>

      <View style={styles.panel} accessible accessibilityLabel={`${formatRupees(balance.owedPaise)} still owed`}>
        <Text style={styles.secondary}>{balance.creditPaise ? 'Paid ahead (credit)' : 'Still owed'}</Text>
        <Text style={haazriStyles.owed}>{formatRupees(balance.creditPaise || balance.owedPaise)}</Text>
        <Line label="Days worked" value={`${formatDays(balance.daysWorked)} (${balance.fullDays} full, ${balance.halfDays} half)`} />
        <Line label="Wages earned" value={formatRupees(balance.earnedPaise)} />
        <Line label="Payments received" value={formatRupees(balance.paymentsPaise)} />
        <Line label="Advances received" value={formatRupees(balance.advancesPaise)} />
        <Line label="Total received" value={formatRupees(balance.receivedPaise)} />
      </View>
      {status ? <Text accessibilityLiveRegion="polite" style={styles.secondary}>{status}</Text> : null}

      {loaded && (
        <>
          <ShiftPanel
            draft={draft}
            onStart={() => setDraft({ stage: 'start' })}
            onEnd={() => setDraft(current => ({ ...current, stage: 'end' }))}
            onRetake={stage => setDraft(current => ({ ...current, stage }))}
            onSave={dayType => void saveShift(dayType)}
            onDiscard={() => setDraft({ stage: 'idle' })}
          />
          <MarkAttendance
            onMark={async (dates, dayType) => {
              await run(async () => {
                const saved = await store.markAttendance(job.id, dates, dayType);
                const type = dayType === 'full' ? 'full' : 'half';
                setStatus(saved
                  ? `Marked ${saved} ${saved === 1 ? 'day' : 'days'} as ${type} day${dates.length > saved ? `; ${dates.length - saved} already recorded` : ''}.`
                  : `Already recorded as ${type} day.`);
              }, 'Could not save attendance.');
            }}
          />
          <RecordMoney
            key={correcting?.id ?? 'new'}
            job={job}
            correcting={correcting}
            advances={openAdvances(job.id, money).filter(entry => entry.id !== correcting?.id)}
            onCancel={() => setCorrecting(undefined)}
            onSave={async entry => {
              await store.saveMoney(entry);
              await refresh();
              setCorrecting(undefined);
              setStatus(`${entry.replacesId ? 'Corrected: ' : 'Saved: '}${kindLabel(entry.kind).toLowerCase()} of ${formatRupees(entry.amountPaise)} on ${entry.date}.`);
            }}
          />
        </>
      )}

      <Text style={styles.heading}>Money received</Text>
      {!money.length && <Text style={styles.secondary}>No payments or advances yet.</Text>}
      {money.length > 0 && (
        <View style={styles.panel}>
          {money.map(entry => {
            const replaced = replacedMoney.has(entry.id);
            const original = entry.replacesId ? byId.get(entry.replacesId) : undefined;
            const settled = entry.settlesAdvanceIds.map(id => byId.get(id)).filter(Boolean) as MoneyEntry[];
            return (
              <View key={entry.id} style={haazriStyles.entry}>
                <View style={styles.row}>
                  <Text style={[styles.label, (replaced || entry.removed) && haazriStyles.struck]}>
                    {entry.date} · {kindLabel(entry.kind)}
                  </Text>
                  <Text style={[styles.label, (replaced || entry.removed) && haazriStyles.struck]}>{formatRupees(entry.amountPaise)}</Text>
                </View>
                {entry.removed && <Text style={haazriStyles.small}>Removed. Not counted.</Text>}
                {replaced && <Text style={haazriStyles.small}>Corrected later. Not counted.</Text>}
                {original && !entry.removed && (
                  <Text style={haazriStyles.small}>Corrects {kindLabel(original.kind).toLowerCase()} of {formatRupees(original.amountPaise)} on {original.date}.</Text>
                )}
                {settled.length > 0 && (
                  <Text style={haazriStyles.small}>
                    Settles {settled.map(advance => `advance of ${formatRupees(advance.amountPaise)} (${advance.date})`).join(', ')}. That advance is already counted once above.
                  </Text>
                )}
                {!replaced && !entry.removed && (
                  <View style={haazriStyles.toggleRow}>
                    <View style={styles.grow}><Button label="Correct" onPress={() => setCorrecting(entry)} /></View>
                    <View style={styles.grow}><Button label="Remove" onPress={() => removeMoney(entry)} /></View>
                  </View>
                )}
              </View>
            );
          })}
        </View>
      )}

      <Text style={styles.heading}>Attendance</Text>
      {!attendance.length && <Text style={styles.secondary}>No days marked yet.</Text>}
      {attendance.length > 0 && (
        <View style={styles.panel}>
          {attendance.map(entry => {
            const replaced = replacedDays.has(entry.id);
            const original = entry.replacesId ? attendanceById.get(entry.replacesId) : undefined;
            return (
              <View key={entry.id} style={haazriStyles.entry}>
                <View style={styles.row}>
                  <Text style={[styles.label, (replaced || entry.removed) && haazriStyles.struck]}>{entry.date}</Text>
                  <Text style={[styles.label, (replaced || entry.removed) && haazriStyles.struck]}>
                    {entry.dayType === 'full' ? 'Full day' : 'Half day'}
                  </Text>
                </View>
                {entry.removed && <Text style={haazriStyles.small}>Removed. Not counted.</Text>}
                {replaced && <Text style={haazriStyles.small}>Corrected later. Not counted.</Text>}
                {original && !entry.removed && (
                  <Text style={haazriStyles.small}>Corrects {original.dayType === 'full' ? 'full day' : 'half day'}.</Text>
                )}
                {(entry.start || entry.end) && (
                  <View style={haazriStyles.photoRow}>
                    {entry.start && <ShiftPhoto label="Start" capture={entry.start} />}
                    {entry.end && <ShiftPhoto label="End" capture={entry.end} />}
                  </View>
                )}
                {!replaced && !entry.removed && (
                  <View style={haazriStyles.toggleRow}>
                    <View style={styles.grow}>
                      <Button label={entry.dayType === 'full' ? 'Make half day' : 'Make full day'} onPress={() => correctDay(entry)} />
                    </View>
                    <View style={styles.grow}><Button label="Remove" onPress={() => removeDay(entry)} /></View>
                  </View>
                )}
              </View>
            );
          })}
        </View>
      )}
    </Screen>
  );
}

function Line({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.row}>
      <Text style={styles.secondary}>{label}</Text>
      <Text style={styles.label}>{value}</Text>
    </View>
  );
}

function kindLabel(kind: MoneyKind) {
  return kind === 'advance' ? 'Advance' : 'Payment';
}

function DateField({ value, onChange, label }: { value: string; onChange: (value: string) => void; label: string }) {
  const valid = isDateKey(value);
  return (
    <View style={haazriStyles.toggleRow}>
      <Button label="‹" onPress={() => onChange(addDays(valid ? value : toDateKey(new Date()), -1))} />
      <TextInput
        style={[styles.input, haazriStyles.dateInput]}
        value={value}
        onChangeText={onChange}
        placeholder="YYYY-MM-DD"
        placeholderTextColor={haazriStyles.placeholder.color}
        accessibilityLabel={label}
        autoCorrect={false}
      />
      <Button label="›" onPress={() => onChange(addDays(valid ? value : toDateKey(new Date()), 1))} />
    </View>
  );
}

function ShiftPanel({ draft, onStart, onEnd, onRetake, onSave, onDiscard }: {
  draft: Draft;
  onStart: () => void;
  onEnd: () => void;
  onRetake: (stage: 'start' | 'end') => void;
  onSave: (dayType: DayType) => void;
  onDiscard: () => void;
}) {
  if (!draft.start) {
    return (
      <View style={styles.panel}>
        <Text style={styles.label}>Start work</Text>
        <Text style={styles.secondary}>Take a live site photo. The GPS location and time are saved with it.</Text>
        <Button label="Start shift and take photo" primary onPress={onStart} />
      </View>
    );
  }

  if (!draft.end) {
    return (
      <View style={styles.panel}>
        <Text style={styles.label}>Shift in progress</Text>
        <ShiftPhoto label="Start" capture={draft.start} />
        <Text style={styles.secondary}>Take a second photo when the work is finished.</Text>
        <Button label="End shift and take photo" primary onPress={onEnd} />
        <Button label="Discard this shift" onPress={onDiscard} />
      </View>
    );
  }

  return (
    <View style={styles.panel}>
      <Text style={styles.label}>Review shift</Text>
      <View style={haazriStyles.photoRow}>
        <ShiftPhoto label="Start" capture={draft.start} />
        <ShiftPhoto label="End" capture={draft.end} />
      </View>
      <Text style={styles.secondary}>Full day or half day?</Text>
      <View style={haazriStyles.toggleRow}>
        <View style={styles.grow}><Button label="Full day" primary onPress={() => onSave('full')} /></View>
        <View style={styles.grow}><Button label="Half day" primary onPress={() => onSave('half')} /></View>
      </View>
      <View style={haazriStyles.toggleRow}>
        <View style={styles.grow}><Button label="Retake start" onPress={() => onRetake('start')} /></View>
        <View style={styles.grow}><Button label="Retake end" onPress={() => onRetake('end')} /></View>
      </View>
      <Button label="Discard this shift" onPress={onDiscard} />
    </View>
  );
}

function ShiftPhoto({ label, capture }: { label: string; capture: ShiftCapture }) {
  return (
    <View style={styles.grow}>
      <Image source={{ uri: capture.photoUri }} style={haazriStyles.photo} accessibilityLabel={`${label} site photo`} />
      <Text style={haazriStyles.small}>{label}</Text>
      <Text style={haazriStyles.small}>{describeCapture(capture)}</Text>
    </View>
  );
}

function MarkAttendance({ onMark }: { onMark: (dates: string[], dayType: DayType) => Promise<void> }) {
  const [date, setDate] = useState(() => toDateKey(new Date()));
  const [dayType, setDayType] = useState<DayType>('full');
  const [count, setCount] = useState('1');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function mark() {
    if (busy) return;
    const days = Number(count);
    if (!isDateKey(date)) return setError('Enter the date as YYYY-MM-DD.');
    if (!Number.isInteger(days) || days < 1 || days > MAX_DAYS_AT_ONCE) {
      return setError(`Days in a row must be a whole number from 1 to ${MAX_DAYS_AT_ONCE}.`);
    }
    const dates = Array.from({ length: days }, (_, index) => addDays(date, index));
    if (dates[dates.length - 1] > toDateKey(new Date())) return setError('Attendance cannot be marked for a future date.');
    setError('');
    setBusy(true);
    try {
      await onMark(dates, dayType);
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.panel}>
      <Text style={styles.label}>Mark attendance</Text>
      <DateField value={date} onChange={setDate} label="Attendance date" />
      <View style={haazriStyles.toggleRow}>
        <View style={styles.grow}><Button label="Full day" primary={dayType === 'full'} onPress={() => setDayType('full')} /></View>
        <View style={styles.grow}><Button label="Half day" primary={dayType === 'half'} onPress={() => setDayType('half')} /></View>
      </View>
      <View style={styles.row}>
        <Text style={[styles.secondary, styles.grow]}>Days in a row, starting on this date</Text>
        <TextInput
          style={[styles.input, { minWidth: 72, textAlign: 'center' }]}
          value={count}
          onChangeText={setCount}
          keyboardType="number-pad"
          accessibilityLabel="Number of days in a row"
        />
      </View>
      {error ? <Text accessibilityLiveRegion="polite" style={haazriStyles.error}>{error}</Text> : null}
      <Button label="Mark attendance" primary onPress={() => void mark()} disabled={busy} />
    </View>
  );
}

type SaveMoney = Parameters<HaazriStore['saveMoney']>[0];

function RecordMoney({ job, correcting, advances, onSave, onCancel }: {
  job: Job;
  correcting?: MoneyEntry;
  advances: MoneyEntry[];
  onSave: (entry: SaveMoney) => Promise<void>;
  onCancel: () => void;
}) {
  const [kind, setKind] = useState<MoneyKind>(correcting?.kind ?? 'payment');
  const [amount, setAmount] = useState(correcting ? String(correcting.amountPaise / 100) : '');
  const [date, setDate] = useState(correcting?.date ?? toDateKey(new Date()));
  const [settles, setSettles] = useState<string[]>(correcting?.settlesAdvanceIds ?? []);
  const [review, setReview] = useState<SaveMoney>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // One ID per entry being recorded, so a double tap or retry is saved once.
  const pendingId = useRef(randomUUID());

  function check() {
    const amountPaise = parseRupees(amount);
    if (!amountPaise) return setError('Enter the amount in rupees, for example 1000.');
    if (!isDateKey(date)) return setError('Enter the date as YYYY-MM-DD.');
    if (date > toDateKey(new Date())) return setError('Money received cannot be dated in the future.');
    setError('');
    setReview({
      id: pendingId.current,
      jobId: job.id,
      date,
      kind,
      amountPaise,
      settlesAdvanceIds: kind === 'payment' ? settles.filter(id => advances.some(advance => advance.id === id)) : [],
      replacesId: correcting?.id ?? null,
      removed: false,
    });
  }

  async function confirm() {
    if (!review || busy) return;
    setBusy(true);
    try {
      await onSave(review);
      pendingId.current = randomUUID();
      setAmount('');
      setSettles([]);
      setReview(undefined);
    } catch (failure) {
      setError(failure instanceof Error && failure.message ? failure.message : 'Could not save. Try again.');
    } finally {
      setBusy(false);
    }
  }

  if (review) {
    return (
      <View style={styles.panel}>
        <Text style={styles.label}>{correcting ? 'Confirm correction' : 'Confirm money received'}</Text>
        <Text style={styles.secondary}>
          {kindLabel(review.kind)} of {formatRupees(review.amountPaise)} from {job.contractor} on {review.date} at {job.worksite}.
        </Text>
        {correcting && (
          <Text style={styles.secondary}>
            Replaces {kindLabel(correcting.kind).toLowerCase()} of {formatRupees(correcting.amountPaise)} on {correcting.date}. The earlier entry stays in history.
          </Text>
        )}
        {review.settlesAdvanceIds.length > 0 && (
          <Text style={styles.secondary}>
            Linked to {review.settlesAdvanceIds.length === 1 ? 'an advance' : `${review.settlesAdvanceIds.length} advances`} already received. Each amount is counted once.
          </Text>
        )}
        {error ? <Text accessibilityLiveRegion="polite" style={haazriStyles.error}>{error}</Text> : null}
        <Button label="Confirm and save" primary onPress={() => void confirm()} disabled={busy} />
        <Button label="Change" onPress={() => setReview(undefined)} disabled={busy} />
      </View>
    );
  }

  return (
    <View style={styles.panel}>
      <Text style={styles.label}>{correcting ? 'Correct money received' : 'Record money received'}</Text>
      <View style={haazriStyles.toggleRow}>
        <View style={styles.grow}><Button label="Payment" primary={kind === 'payment'} onPress={() => setKind('payment')} /></View>
        <View style={styles.grow}><Button label="Advance" primary={kind === 'advance'} onPress={() => setKind('advance')} /></View>
      </View>
      <TextInput
        style={styles.input}
        placeholder="Amount (₹)"
        placeholderTextColor={haazriStyles.placeholder.color}
        value={amount}
        onChangeText={setAmount}
        keyboardType="decimal-pad"
        accessibilityLabel="Amount in rupees"
      />
      <SpeakButton label="Speak amount" onTranscript={text => {
        const number = extractNumber(text);
        if (number) {
          setAmount(number);
          setError('');
        } else {
          setError('Could not hear an amount. Type it instead.');
        }
      }} />
      <DateField value={date} onChange={setDate} label="Date received" />
      {kind === 'payment' && advances.length > 0 && (
        <>
          <Text style={styles.secondary}>
            Did this payment settle an advance? Enter only the cash handed over now; the advance is already counted.
          </Text>
          {advances.map(advance => {
            const selected = settles.includes(advance.id);
            return (
              <Button
                key={advance.id}
                label={`${selected ? '✓ ' : ''}Settles advance of ${formatRupees(advance.amountPaise)} (${advance.date})`}
                primary={selected}
                onPress={() => setSettles(current => selected ? current.filter(id => id !== advance.id) : [...current, advance.id])}
              />
            );
          })}
        </>
      )}
      {error ? <Text accessibilityLiveRegion="polite" style={haazriStyles.error}>{error}</Text> : null}
      <Button label="Review" primary onPress={check} />
      {correcting && <Button label="Cancel correction" onPress={onCancel} />}
    </View>
  );
}
