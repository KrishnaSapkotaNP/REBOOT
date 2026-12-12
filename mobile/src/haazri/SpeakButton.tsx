import { requireOptionalNativeModule } from 'expo';
import { useEffect, useRef, useState } from 'react';
import { Platform, Text, View } from 'react-native';
import { Button, styles } from '../components/ui';
import { haazriStyles } from './styles';

/** Language used for recognition. Hindi covers most Hinglish speech in the pilot. */
const SPEECH_LANGUAGE = 'hi-IN';

type SpeechRecognition = typeof import('expo-speech-recognition');
type SpeakButtonProps = { label: string; onTranscript: (text: string) => void };

// The package eagerly loads its native module. Older development builds may lack it.
const speechRecognition = Platform.OS === 'web' || requireOptionalNativeModule('ExpoSpeechRecognition')
  ? require('expo-speech-recognition') as SpeechRecognition
  : null;

export function SpeakButton(props: SpeakButtonProps) {
  if (!speechRecognition) return null;
  return <SpeechInput {...props} speech={speechRecognition} />;
}

/**
 * Tap to speak, then the recognised text is handed back once. The caller puts
 * it into a field, and the worker still confirms before anything is saved.
 * Only one Speak button listens at a time.
 */
function SpeechInput({ label, onTranscript, speech }: SpeakButtonProps & { speech: SpeechRecognition }) {
  const { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } = speech;
  const [listening, setListening] = useState(false);
  const [message, setMessage] = useState('');
  const [partial, setPartial] = useState('');
  const mine = useRef(false);
  const onTranscriptRef = useRef(onTranscript);

  useEffect(() => {
    onTranscriptRef.current = onTranscript;
  }, [onTranscript]);

  useSpeechRecognitionEvent('result', event => {
    if (!mine.current) return;
    const text = event.results[0]?.transcript?.trim() ?? '';
    if (!event.isFinal) {
      setPartial(text);
      return;
    }
    setPartial('');
    if (text) {
      setMessage('');
      onTranscriptRef.current(text);
    } else {
      setMessage('Could not hear anything. Try again or type it.');
    }
  });

  useSpeechRecognitionEvent('end', () => {
    if (!mine.current) return;
    mine.current = false;
    setListening(false);
    setPartial('');
  });

  useSpeechRecognitionEvent('error', event => {
    if (!mine.current) return;
    mine.current = false;
    setListening(false);
    setPartial('');
    setMessage(event.error === 'no-speech'
      ? 'Could not hear anything. Try again or type it.'
      : `Speech could not start: ${event.message || event.error}. Type it instead.`);
  });

  async function toggle() {
    if (listening) {
      ExpoSpeechRecognitionModule.stop();
      return;
    }
    setMessage('');
    if (!ExpoSpeechRecognitionModule.isRecognitionAvailable()) {
      setMessage('Speech recognition is not available on this phone. Type it instead.');
      return;
    }
    const permission = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
    if (!permission.granted) {
      setMessage('Allow microphone access in your phone settings to speak.');
      return;
    }
    mine.current = true;
    setListening(true);
    ExpoSpeechRecognitionModule.start({ lang: SPEECH_LANGUAGE, interimResults: true });
  }

  return (
    <View style={haazriStyles.speakBox}>
      <Button label={listening ? 'Stop listening' : label} onPress={() => void toggle()} />
      {listening && <Text accessibilityLiveRegion="polite" style={styles.secondary}>{partial || 'Listening…'}</Text>}
      {message ? <Text accessibilityLiveRegion="polite" style={haazriStyles.error}>{message}</Text> : null}
    </View>
  );
}
