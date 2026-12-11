import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { EMERGENCIES, MAX_MESSAGE_LENGTH, type EmergencyCategory } from '../mesh/PacketVerifier';
import { Button, styles } from './ui';

const quickCategories = ['flood', 'medical', 'fire', 'trapped'] as const;

export function EmergencyComposer({ ready, busy, onSend }: {
  ready: boolean;
  busy: boolean;
  onSend: (category: EmergencyCategory, message: string, attachLocation: boolean) => Promise<boolean>;
}) {
  const [open, setOpen] = useState(false);
  const [category, setCategory] = useState<EmergencyCategory>();
  const [message, setMessage] = useState('');
  const [attachLocation, setAttachLocation] = useState(false);
  const count = Array.from(message).length;

  async function submit() {
    if (!category || !message.trim() || busy || !ready) return;
    if (await onSend(category, message.trim(), attachLocation)) {
      setOpen(false);
      setCategory(undefined);
      setMessage('');
      setAttachLocation(false);
    }
  }

  if (!open) {
    const disabled = !ready || busy;
    return (
      <>
        <View style={hero.pulse}>
          <View pointerEvents="none" style={[hero.ring, hero.outerRing]} />
          <View pointerEvents="none" style={[hero.ring, hero.innerRing]} />
          <Pressable
            accessibilityRole="button"
            disabled={disabled}
            onPress={() => setOpen(true)}
            style={({ pressed }) => [hero.send, (disabled || pressed) && styles.dim]}
          >
            <Text style={hero.sendLabel}>⚠  Send emergency SOS</Text>
          </Pressable>
        </View>
        <View style={hero.quickChoices}>
          {quickCategories.map(option => (
            <Pressable
              key={option}
              accessibilityRole="button"
              disabled={disabled}
              onPress={() => { setCategory(option); setOpen(true); }}
              style={({ pressed }) => [hero.chip, (disabled || pressed) && styles.dim]}
            >
              <Text style={hero.chipLabel}>{EMERGENCIES[option]}</Text>
            </Pressable>
          ))}
        </View>
        <Text style={[styles.secondary, hero.center]}>Works offline through nearby REBOOT phones.</Text>
      </>
    );
  }

  return (
    <>
      <Text style={styles.label}>Select an emergency</Text>
      <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {(Object.keys(EMERGENCIES) as EmergencyCategory[]).map(option => (
          <Pressable
            key={option}
            accessibilityRole="radio"
            accessibilityState={{ checked: category === option, disabled: busy }}
            disabled={busy}
            onPress={() => setCategory(option)}
            style={[category === option ? styles.button : styles.outline, { padding: 10 }]}
          >
            <Text style={category === option ? styles.buttonText : styles.label}>{EMERGENCIES[option]}</Text>
          </Pressable>
        ))}
      </View>
      {category && (
        <>
          <View style={styles.row}>
            <Text style={styles.label}>Describe what you need</Text>
            <Text style={styles.secondary}>{count}/{MAX_MESSAGE_LENGTH}</Text>
          </View>
          <TextInput
            accessibilityLabel="Describe what you need"
            value={message}
            onChangeText={value => setMessage(Array.from(value).slice(0, MAX_MESSAGE_LENGTH).join(''))}
            editable={!busy}
            maxLength={MAX_MESSAGE_LENGTH * 2}
            placeholder="Tell the volunteer what happened and where to find you"
            placeholderTextColor="#9aa9ad"
            multiline
            style={[styles.input, styles.message]}
          />
          <Pressable
            accessibilityRole="checkbox"
            accessibilityState={{ checked: attachLocation, disabled: busy }}
            disabled={busy}
            onPress={() => setAttachLocation(!attachLocation)}
            style={styles.outline}
          >
            <Text style={styles.label}>{attachLocation ? 'Location will be shared' : 'Include my GPS location'}</Text>
          </Pressable>
          {attachLocation && <Text style={styles.secondary}>Nearby relay devices can read and forward the location.</Text>}
          <Button label="Send over offline mesh" onPress={() => void submit()} disabled={busy || !message.trim()} primary />
        </>
      )}
      <Button label="Close message" onPress={() => setOpen(false)} disabled={busy} />
    </>
  );
}

const hero = StyleSheet.create({
  pulse: { marginVertical: 10, marginHorizontal: 8, position: 'relative' },
  ring: { position: 'absolute', borderWidth: 1, borderColor: '#C96562', borderRadius: 48 },
  outerRing: { top: -9, bottom: -9, left: -9, right: -9, opacity: 0.35 },
  innerRing: { top: -5, bottom: -5, left: -5, right: -5, opacity: 0.7 },
  send: { minHeight: 56, backgroundColor: '#AA3146', borderColor: '#FF9B72', borderWidth: 2, borderRadius: 32, paddingVertical: 13, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center' },
  sendLabel: { color: '#FFF7F3', fontWeight: '800', fontSize: 17, textAlign: 'center' },
  quickChoices: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  chip: { minHeight: 44, justifyContent: 'center', backgroundColor: '#24364B', borderColor: '#465D76', borderWidth: 1, borderRadius: 20, paddingHorizontal: 11, paddingVertical: 8 },
  chipLabel: { color: '#F1F5FC', fontSize: 13, fontWeight: '600' },
  center: { textAlign: 'center', fontSize: 13 },
});
