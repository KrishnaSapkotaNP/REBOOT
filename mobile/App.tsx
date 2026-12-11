import type { Session } from '@supabase/supabase-js';
import * as SecureStore from 'expo-secure-store';
import { useEffect, useState } from 'react';
import { AppState, Modal, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { SectionTabs, type Section } from './src/components/SectionTabs';
import { Button, Screen, styles } from './src/components/ui';
import { HaazriScreen } from './src/haazri/HaazriScreen';
import { AuthScreen } from './src/screens/AuthScreen';
import { SosScreen } from './src/screens/SosScreen';
import { supabase } from './src/services/auth';

type AccessChoice = 'guest' | 'account';
const ACCESS_CHOICE_KEY = 'reboot.access-choice';

export default function App() {
  const [session, setSession] = useState<Session | null | undefined>(supabase ? undefined : null);
  const [choice, setChoice] = useState<AccessChoice | null>();
  const [name, setName] = useState<string | null>();
  const [draftName, setDraftName] = useState('');
  const [savingName, setSavingName] = useState(false);
  const [nameError, setNameError] = useState('');
  const [accountForm, setAccountForm] = useState(false);
  const [section, setSection] = useState<Section>('sos');
  const [haazriOpened, setHaazriOpened] = useState(false);

  function openSection(value: Section) {
    if (value === 'haazri') setHaazriOpened(true);
    setSection(value);
  }

  useEffect(() => {
    let active = true;
    void SecureStore.getItemAsync('reboot.display-name').catch(() => null).then(saved => {
      if (active) setName(saved?.trim() || null);
    });
    void SecureStore.getItemAsync(ACCESS_CHOICE_KEY).catch(() => null).then(saved => {
      if (active) {
        setChoice(current => current === undefined
          ? saved === 'guest' || saved === 'account' ? saved : null
          : current);
      }
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!supabase) return;
    const auth = supabase.auth;
    const { data: { subscription } } = auth.onAuthStateChange((_event, current) => setSession(current));
    const foreground = AppState.addEventListener('change', state => {
      if (state === 'active') void auth.startAutoRefresh();
      else void auth.stopAutoRefresh();
    });
    return () => {
      subscription.unsubscribe();
      foreground.remove();
      void auth.stopAutoRefresh();
    };
  }, []);

  useEffect(() => {
    if (choice !== null || !session) return;
    setChoice('account');
    void SecureStore.setItemAsync(ACCESS_CHOICE_KEY, 'account').catch(() => undefined);
  }, [choice, session]);

  function chooseAccess(value: AccessChoice) {
    setChoice(value);
    void SecureStore.setItemAsync(ACCESS_CHOICE_KEY, value).catch(error => {
      console.warn('Could not save the REBOOT sign-in preference.', error);
    });
  }

  function useGuestAccess() {
    chooseAccess('guest');
    setAccountForm(false);
  }

  function useAccount(current: Session) {
    setSession(current);
    chooseAccess('account');
    setAccountForm(false);
  }

  async function signOut() {
    const result = await supabase?.auth.signOut({ scope: 'local' });
    if (result?.error) throw result.error;
    useGuestAccess();
  }

  async function saveName() {
    const value = draftName.trim();
    if (!value || savingName) return;
    setSavingName(true);
    setNameError('');
    try {
      await SecureStore.setItemAsync('reboot.display-name', value);
      setName(value);
    } catch {
      setNameError('Could not save your name. Try again.');
    } finally {
      setSavingName(false);
    }
  }

  const restoring = choice === undefined || (choice !== 'guest' && session === undefined);
  const showFirstPrompt = choice === null && session === null;
  const signedIn = choice !== 'guest' && !!session;
  const accountId = choice === 'guest' ? 'demo' : session?.user.id ?? 'demo';

  return (
    <SafeAreaProvider>
      {name === undefined ? (
        <Screen><Text style={styles.secondary}>Opening REBOOT…</Text></Screen>
      ) : name === null ? (
        <Screen>
          <Text style={styles.heading}>What should we call you?</Text>
          <Text style={styles.secondary}>Enter a display name. You can use a nickname.</Text>
          <TextInput style={styles.input} accessibilityLabel="Display name" value={draftName}
            onChangeText={setDraftName} maxLength={32} editable={!savingName} returnKeyType="done"
            onSubmitEditing={() => void saveName()} />
          <Button label="Continue" primary disabled={!draftName.trim() || savingName} onPress={() => void saveName()} />
          {!!nameError && <Text accessibilityLiveRegion="polite" style={styles.secondary}>{nameError}</Text>}
        </Screen>
      ) : restoring ? (
        <Screen>
          <Text style={styles.secondary}>Opening REBOOT…</Text>
          <Button label="Do later" onPress={useGuestAccess} />
        </Screen>
      ) : showFirstPrompt ? (
        <AuthScreen onSignedIn={useAccount} onLater={useGuestAccess} />
      ) : (
        <>
          {/* Inactive sections are hidden, not unmounted, so the nearby relay keeps running. */}
          <View style={[appStyles.section, section === 'haazri' && appStyles.hidden]}>
            <SosScreen
              key={accountId}
              displayName={name}
              section={section}
              onSectionChange={openSection}
              accountId={accountId}
              reliefToken={signedIn ? session?.access_token : undefined}
              onSignOut={signedIn ? signOut : undefined}
              onOpenAccount={supabase && !signedIn ? () => {
                if (session) useAccount(session);
                else setAccountForm(true);
              } : undefined}
            />
          </View>
          {haazriOpened && (
            <View style={[appStyles.section, section !== 'haazri' && appStyles.hidden]}>
              <HaazriScreen key={accountId} accountId={accountId} />
            </View>
          )}
          <SectionTabs value={section} onChange={openSection} />
          {accountForm && (
            <Modal onRequestClose={() => setAccountForm(false)}>
              <SafeAreaProvider>
                <AuthScreen onSignedIn={useAccount} onLater={() => setAccountForm(false)} />
              </SafeAreaProvider>
            </Modal>
          )}
        </>
      )}
    </SafeAreaProvider>
  );
}

const appStyles = StyleSheet.create({
  section: { flex: 1 },
  hidden: { display: 'none' },
});
