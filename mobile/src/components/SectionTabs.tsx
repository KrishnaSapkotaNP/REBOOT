import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

export type Section = 'sos' | 'haazri' | 'relay' | 'recovery' | 'help';

const sections: { value: Section; label: string; icon: string }[] = [
  { value: 'sos', label: 'Home', icon: '⌂' },
  { value: 'haazri', label: 'Wage Ledger', icon: '▤' },
  { value: 'relay', label: 'SOS Relay', icon: '◎' },
  { value: 'recovery', label: 'Recovery', icon: '↻' },
  { value: 'help', label: 'Profile / Help', icon: '◉' },
];

export function SectionTabs({ value, onChange }: { value: Section; onChange: (value: Section) => void }) {
  const insets = useSafeAreaInsets();
  return (
    <View accessibilityRole="tablist" style={[tabStyles.bar, { paddingBottom: Math.max(insets.bottom, 5) }]}>
      {sections.map(section => {
        const selected = section.value === value;
        return (
          <Pressable
            key={section.value}
            accessibilityRole="tab"
            accessibilityLabel={section.label}
            accessibilityState={{ selected }}
            onPress={() => onChange(section.value)}
            style={[tabStyles.tab, selected && tabStyles.selected]}
          >
            <Text accessible={false} style={[tabStyles.icon, selected && tabStyles.active]}>{section.icon}</Text>
            <Text style={[tabStyles.label, selected && tabStyles.active]}>{section.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const tabStyles = StyleSheet.create({
  bar: { flexDirection: 'row', paddingHorizontal: 6, backgroundColor: '#192638', borderTopWidth: 1, borderColor: '#33475F' },
  tab: { flex: 1, minHeight: 57, paddingVertical: 5, paddingHorizontal: 3, gap: 3, alignItems: 'center', justifyContent: 'center', borderTopWidth: 2, borderColor: 'transparent' },
  selected: { borderTopColor: '#51D6C5', backgroundColor: '#1C3543' },
  icon: { color: '#B4C2D4', fontSize: 20, fontWeight: '700', lineHeight: 23 },
  label: { color: '#B4C2D4', fontSize: 11, fontWeight: '600', textAlign: 'center' },
  active: { color: '#67E2CF' },
});
