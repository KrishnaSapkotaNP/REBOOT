import type { Session } from '@supabase/supabase-js';
import { useEffect, useRef, useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import { Button, Screen, styles } from '../components/ui';
import { supabase } from '../services/auth';

export function AuthScreen({ onLater, onSignedIn }: {
  onLater: () => void;
  onSignedIn: (session: Session) => void;
}) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const dismissed = useRef(false);

  useEffect(() => {
    dismissed.current = false;
    return () => { dismissed.current = true; };
  }, []);

  async function submit(createAccount: boolean) {
    if (!supabase || busy || !email.trim() || !password) return;
    setBusy(true);
    setStatus('');
    try {
      const credentials = { email: email.trim(), password };
      const { data, error } = createAccount
        ? await supabase.auth.signUp(credentials)
        : await supabase.auth.signInWithPassword(credentials);
      if (error) throw error;
      if (dismissed.current) return;
      if (data.session) {
        onSignedIn(data.session);
      } else if (createAccount) {
        setPassword('');
        setStatus('Check your email to confirm your account, then sign in.');
      }
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Could not reach sign-in. Try again online.');
    } finally {
      setBusy(false);
    }
  }

  function doLater() {
    dismissed.current = true;
    onLater();
  }

  return (
    <Screen>
      <Text style={styles.heading}>Sign in or create an account</Text>
      <Text style={styles.secondary}>You can use REBOOT now and add an account later.</Text>
      {!supabase ? (
        <View style={styles.panel}>
          <Text style={styles.secondary}>Account sign-in is unavailable on this build.</Text>
          <Button label="Do later" onPress={doLater} primary />
        </View>
      ) : (
        <View style={styles.panel}>
          <Text style={styles.label}>Email</Text>
          <TextInput
            accessibilityLabel="Email"
            autoCapitalize="none"
            autoComplete="email"
            keyboardType="email-address"
            editable={!busy}
            value={email}
            onChangeText={setEmail}
            style={styles.input}
          />
          <Text style={styles.label}>Password</Text>
          <TextInput
            accessibilityLabel="Password"
            secureTextEntry
            autoComplete="current-password"
            editable={!busy}
            value={password}
            onChangeText={setPassword}
            style={styles.input}
          />
          <Button label={busy ? 'Connecting…' : 'Sign in'} disabled={busy || !email.trim() || !password} onPress={() => void submit(false)} primary />
          <Button label="Create account" disabled={busy || !email.trim() || !password} onPress={() => void submit(true)} />
          <Button label="Do later" onPress={doLater} />
          {status ? <Text accessibilityLiveRegion="polite" style={styles.secondary}>{status}</Text> : null}
        </View>
      )}
    </Screen>
  );
}
