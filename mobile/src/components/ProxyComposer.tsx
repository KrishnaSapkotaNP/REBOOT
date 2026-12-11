import { useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import { MAX_MESSAGE_LENGTH } from '../mesh/PacketVerifier';
import { makeProxyMessage } from '../services/reliefDesk';
import { Button, styles } from './ui';

export function ProxyComposer({ ready, busy, onSend }: {
  ready: boolean;
  busy: boolean;
  onSend: (message: string) => Promise<boolean>;
}) {
  const [location, setLocation] = useState('');
  const [details, setDetails] = useState('');
  const message = makeProxyMessage(location, details);
  const count = Array.from(message).length;
  const valid = !!location.trim() && !!details.trim() && count <= MAX_MESSAGE_LENGTH;

  async function submit() {
    if (!valid || !ready || busy || !await onSend(message)) return;
    setLocation('');
    setDetails('');
  }

  return (
    <View style={styles.panel}>
      <Text accessibilityRole="header" style={styles.label}>Local volunteer proxy</Text>
      <Text style={styles.secondary}>Report for someone else. Enter where to find them and what they need. Nearby REBOOT phones can carry the report offline.</Text>
      <Text style={styles.label}>Where are they?</Text>
      <TextInput
        accessibilityLabel="Their location or landmark"
        style={styles.input}
        value={location}
        onChangeText={setLocation}
        editable={!busy}
        maxLength={150}
        placeholder="Area, street, or nearby landmark"
        placeholderTextColor="#9aa9ad"
      />
      <Text style={styles.label}>What help do they need?</Text>
      <TextInput
        accessibilityLabel="Help needed"
        style={[styles.input, styles.message]}
        value={details}
        onChangeText={setDetails}
        editable={!busy}
        maxLength={MAX_MESSAGE_LENGTH}
        placeholder="Describe the help needed"
        placeholderTextColor="#9aa9ad"
        multiline
      />
      <Text style={styles.secondary}>{count}/{MAX_MESSAGE_LENGTH} characters including location</Text>
      <Button label="Send proxy report" onPress={() => void submit()} disabled={!valid || !ready || busy} primary />
    </View>
  );
}
