import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

export type Section = 'sos' | 'haazri';

const SECTIONS: { value: Section; label: string }[] = [
  { value: 'sos', label: 'Offline SOS' },
  { value: 'haazri', label: 'Haazri Hisaab' },
];

/** Bottom bar for switching between REBOOT's sections. */
export function SectionTabs({ value, onChange }: { value: Section; onChange: (value: Section) => void }) {
  const insets = useSafeAreaInsets();
  return (
    <View accessibilityRole="tablist" style={[tabStyles.bar, { paddingBottom: Math.max(insets.bottom, 8) }]}>
      {SECTIONS.map(section => {
        const selected = section.value === value;
        return (
          <Pressable
            key={section.value}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            onPress={() => onChange(section.value)}
            style={[tabStyles.tab, selected && tabStyles.selected]}
          >
            <Text style={[tabStyles.label, selected && tabStyles.selectedLabel]}>{section.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const tabStyles = StyleSheet.create({
  bar: { flexDirection: 'row', gap: 8, paddingHorizontal: 12, paddingTop: 8, backgroundColor: '#1b2930' },
  tab: { flex: 1, paddingVertical: 12, borderRadius: 10, alignItems: 'center' },
  selected: { backgroundColor: '#f8c77a' },
  label: { color: '#afbec2', fontSize: 15, fontWeight: '700' },
  selectedLabel: { color: '#211a12' },
});
