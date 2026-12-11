import type { PropsWithChildren, ReactNode } from 'react';
import { Pressable, ScrollView, StatusBar, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

export function Screen({ children, header, tabbed }: PropsWithChildren<{ header?: ReactNode; tabbed?: boolean }>) {
  return (
    <SafeAreaView style={styles.screen} edges={tabbed ? ['top', 'left', 'right'] : undefined}>
      <StatusBar barStyle="light-content" />
      {header && <View style={styles.header}>{header}</View>}
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {!header && <Text style={styles.title}>REBOOT</Text>}
        {children}
      </ScrollView>
    </SafeAreaView>
  );
}

export function Button({ label, onPress, disabled, primary }: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  primary?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [primary ? styles.button : styles.outline, (disabled || pressed) && styles.dim]}
    >
      <Text style={primary ? styles.buttonText : styles.label}>{label}</Text>
    </Pressable>
  );
}

export const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#101A2C' },
  header: { backgroundColor: '#192638', borderBottomWidth: 1, borderBottomColor: '#34475D' },
  content: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 22, gap: 14, width: '100%', maxWidth: 560, alignSelf: 'center' },
  title: { color: '#F4F8FF', fontSize: 19, fontWeight: '800', letterSpacing: 1 },
  heading: { color: '#f4f7f6', fontSize: 27, fontWeight: '800' },
  secondary: { color: '#afbec2', fontSize: 15, lineHeight: 22 },
  panel: { backgroundColor: '#1A2739', borderColor: '#354962', borderWidth: 1, borderRadius: 14, padding: 15, gap: 11 },
  label: { color: '#f4f7f6', fontSize: 16, fontWeight: '600' },
  input: { color: '#f4f7f6', backgroundColor: '#111C2F', padding: 14, borderRadius: 10, fontSize: 16 },
  message: { minHeight: 92, textAlignVertical: 'top' },
  button: { backgroundColor: '#59DBCA', padding: 14, borderRadius: 10, alignItems: 'center' },
  buttonText: { color: '#102B30', fontWeight: '800', fontSize: 16, textAlign: 'center' },
  outline: { borderWidth: 1, borderColor: '#526881', padding: 14, borderRadius: 10, alignItems: 'center' },
  dim: { opacity: 0.5 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  grow: { flex: 1 },
});
