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
  cameraFrame: { borderRadius: 16, overflow: 'hidden', backgroundColor: '#000', aspectRatio: 3 / 4 },
  cameraPreview: { flex: 1 },
  cameraOverlay: { position: 'absolute', left: 12, right: 12, bottom: 12, gap: 2 },
  overlayText: { color: '#fff', fontSize: 13, fontWeight: '600', textShadowColor: '#000', textShadowRadius: 4 },
  shutter: { backgroundColor: '#f8c77a', padding: 16, borderRadius: 12, alignItems: 'center' },
  shutterText: { color: '#211a12', fontWeight: '800', fontSize: 17 },
  photo: { width: 84, height: 112, borderRadius: 10, backgroundColor: '#000' },
  photoRow: { flexDirection: 'row', gap: 10 },
  speakBox: { gap: 8 },
  stampFrame: { width: '100%', backgroundColor: '#000', overflow: 'hidden' },
  stampBar: { position: 'absolute', left: 0, right: 0, bottom: 0, padding: 10, gap: 2, backgroundColor: 'rgba(0, 0, 0, 0.6)' },
  stampTitle: { color: '#f8c77a', fontSize: 15, fontWeight: '800' },
  stampText: { color: '#ffffff', fontSize: 13, fontWeight: '600' },
});
