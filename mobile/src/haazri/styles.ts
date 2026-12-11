import { StyleSheet } from 'react-native';

/** Extra styles for Haazri Hisaab, matching the palette in components/ui.tsx. */
export const haazriStyles = StyleSheet.create({
  placeholder: { color: '#77898f' },
  amount: { color: '#f8c77a', fontSize: 22, fontWeight: '800' },
  owed: { color: '#f8c77a', fontSize: 34, fontWeight: '800' },
  error: { color: '#ff9b8a', fontSize: 15, lineHeight: 22 },
  alignEnd: { alignItems: 'flex-end' },
  struck: { textDecorationLine: 'line-through', opacity: 0.55 },
  toggleRow: { flexDirection: 'row', gap: 10 },
  dateInput: { flex: 1, textAlign: 'center' },
  entry: { borderTopWidth: 1, borderTopColor: '#2c3d45', paddingTop: 10, gap: 6 },
  small: { color: '#afbec2', fontSize: 13 },
});
