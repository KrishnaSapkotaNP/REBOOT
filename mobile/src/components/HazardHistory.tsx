import { Linking, Pressable, Text, View } from 'react-native';
import { styles } from './ui';
import type { HazardLookup } from '../services/indiaHazards';

export function HazardHistory({ result }: { result: HazardLookup }) {
  if (result.status === 'outside-india') return <Text style={styles.secondary}>Hazard history is available for India.</Text>;
  if (result.status === 'unavailable') return <Text style={styles.secondary}>Could not identify your state or territory. Try again when location services and internet access are available.</Text>;
  if (result.status === 'uncovered') return <Text style={styles.secondary}>No matching historical coverage for {result.region}.</Text>;
  if (result.status !== 'covered') return null;

  return (
    <View style={{ gap: 6 }}>
      <Text style={styles.label}>{result.district ? result.district + ", " : ""}{result.region} · 1960–2018</Text>
      {result.events.map(([type, count]) => (
        <Text key={type} style={styles.secondary}>{type.charAt(0).toUpperCase() + type.slice(1)} · {count} recorded events</Text>
      ))}
      {result.events.length === 0 && <Text style={styles.secondary}>The dataset shows no repeated hazard types for this region.</Text>}
      <Text style={styles.secondary}>{result.district ? 'Events recorded at district level.' : 'State-level history. Conditions can vary within the state.'}</Text>
      <Pressable accessibilityRole="link" onPress={() => void Linking.openURL('https://doi.org/10.7927/zz3b-8y61').catch(() => undefined)}>
        <Text style={[styles.secondary, { textDecorationLine: 'underline' }]}>Source · Geocoded Disasters dataset</Text>
      </Pressable>
    </View>
  );
}
