import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { openHaazriStore } from '../haazri/HaazriStore';
import { activeEntries, calculateBalance, formatDays, formatRupees, toDateKey } from '../haazri/ledger';
import { styles } from './ui';

type Summary = { jobCount: number; days: number; earnings: number; owed: number };

export function HomeWageCard({ accountId, onOpen }: { accountId: string; onOpen: () => void }) {
  const [summary, setSummary] = useState<Summary>();
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    let active = true;
    async function load() {
      const store = await openHaazriStore(accountId);
      const jobs = await store.listJobs();
      const month = toDateKey(new Date()).slice(0, 7);
      const stats = await Promise.all(jobs.map(async job => {
        const [attendance, money] = await Promise.all([store.listAttendance(job.id), store.listMoney(job.id)]);
        const monthAttendance = activeEntries(attendance).filter(entry => entry.date.startsWith(month));
        return {
          month: calculateBalance(job, monthAttendance, []),
          overall: calculateBalance(job, attendance, money),
        };
      }));
      if (active) {
        setSummary(stats.reduce((total, job) => ({
          jobCount: jobs.length,
          days: total.days + job.month.daysWorked,
          earnings: total.earnings + job.month.earnedPaise,
          owed: total.owed + job.overall.owedPaise,
        }), { jobCount: jobs.length, days: 0, earnings: 0, owed: 0 }));
      }
    }
    void load().catch(() => { if (active) setUnavailable(true); });
    return () => { active = false; };
  }, [accountId]);

  return (
    <View style={[styles.panel, card.frame]}>
      <View style={card.titleRow}>
        <Text accessible={false} style={card.icon}>▤</Text>
        <Text accessibilityRole="header" style={[styles.label, styles.grow]}>Haazri Hisaab</Text>
      </View>
      {summary && summary.jobCount > 0 ? (
        <>
          <Text style={styles.secondary}>This month</Text>
          <View style={card.stats}>
            <View style={styles.grow}>
              <Text style={card.value}>{formatDays(summary.days)}</Text>
              <Text style={styles.secondary}>Days logged</Text>
            </View>
            <View style={styles.grow}>
              <Text style={card.value}>{formatRupees(summary.earnings)}</Text>
              <Text style={styles.secondary}>Wages earned</Text>
            </View>
          </View>
          <Text style={styles.secondary}>{formatRupees(summary.owed)} still owed across all jobs</Text>
        </>
      ) : (
        <Text style={styles.secondary}>
          {summary ? 'Add a job to start tracking attendance and wages.' : unavailable ? 'Wage summary is unavailable.' : 'Opening your wage summary…'}
        </Text>
      )}
      <Pressable accessibilityRole="button" onPress={onOpen} style={({ pressed }) => [card.button, pressed && styles.dim]}>
        <Text style={card.buttonLabel}>{summary?.jobCount === 0 ? 'Open wage ledger · Add a job' : 'Open wage ledger'}</Text>
      </Pressable>
    </View>
  );
}

const card = StyleSheet.create({
  frame: { backgroundColor: '#142E37', borderColor: '#398F89' },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  icon: { color: '#61DCC9', fontSize: 20, fontWeight: '800' },
  stats: { flexDirection: 'row', flexWrap: 'wrap', gap: 16 },
  value: { color: '#E7FCF7', fontSize: 21, fontWeight: '800' },
  button: { borderRadius: 11, borderWidth: 1, borderColor: '#3E9C92', backgroundColor: '#1E4D53', minHeight: 47, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 8 },
  buttonLabel: { color: '#E7FCF7', fontSize: 15, fontWeight: '700', textAlign: 'center' },
});
