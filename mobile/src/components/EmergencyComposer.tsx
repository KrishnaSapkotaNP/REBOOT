import { useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { EMERGENCIES, MAX_MESSAGE_LENGTH, type EmergencyCategory } from '../mesh/PacketVerifier';
import { Button, styles } from './ui';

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

  if (!open) return <Button label="Send message" onPress={() => setOpen(true)} disabled={!ready || busy} primary />;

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
