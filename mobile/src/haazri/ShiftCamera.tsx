import { CameraView, useCameraPermissions } from 'expo-camera';
import * as FileSystem from 'expo-file-system/legacy';
import { useEffect, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Button, Screen, styles } from '../components/ui';
import { requestLocation } from '../services/deviceLocation';
import { formatCoordinates } from '../utils/position';
import type { ShiftCapture } from './ledger';
import { haazriStyles } from './styles';

type Props = {
  title: string;
  /** Called after the photo, GPS fix and time are taken together. */
  onCaptured: (capture: ShiftCapture) => void;
  onCancel: () => void;
};

/**
 * Live camera only: the picture is taken from the preview, never picked from
 * the gallery. The photo, GPS fix and time are captured in one step, and the
 * camera is turned off again once the shot is saved.
 */
export function ShiftCamera({ title, onCaptured, onCancel }: Props) {
  const [permission, requestPermission] = useCameraPermissions();
  const camera = useRef<CameraView>(null);
  const [now, setNow] = useState(Date.now());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  async function capture() {
    if (busy || !camera.current) return;
    setBusy(true);
    setError('');
    try {
      const photo = await camera.current.takePictureAsync({ quality: 0.7, shutterSound: false });
      if (!photo?.uri) throw new Error('The photo could not be taken. Try again.');
      const fix = await requestLocation().catch(() => null);
      if (!fix) throw new Error('GPS is not available. Turn on location and tap Retry.');
      const capturedAt = Date.now();
      const directory = `${FileSystem.documentDirectory}haazri-photos/`;
      await FileSystem.makeDirectoryAsync(directory, { intermediates: true }).catch(() => undefined);
      const savedUri = `${directory}${capturedAt}.jpg`;
      await FileSystem.copyAsync({ from: photo.uri, to: savedUri });
      onCaptured({
        photoUri: savedUri,
        latitude: fix.latitude,
        longitude: fix.longitude,
        accuracy: fix.accuracy,
        capturedAt,
      });
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not save the photo. Try again.');
    } finally {
      setBusy(false);
    }
  }

  if (!permission) return <Screen><Text style={styles.secondary}>Checking camera…</Text></Screen>;
  if (!permission.granted) {
    return (
      <Screen>
        <Text style={styles.heading}>{title}</Text>
        <Text style={styles.secondary}>
          REBOOT needs the camera to take the site photo. Photos stay on this phone.
        </Text>
        <Button label="Allow camera" primary onPress={() => void requestPermission()} />
        <Button label="Cancel" onPress={onCancel} />
      </Screen>
    );
  }

  return (
    <Screen>
      <Text style={styles.heading}>{title}</Text>
      <View style={haazriStyles.cameraFrame}>
        <CameraView ref={camera} style={haazriStyles.cameraPreview} facing="back" />
        <View style={haazriStyles.cameraOverlay} pointerEvents="none">
          <Text style={haazriStyles.overlayText}>{new Date(now).toLocaleString('en-IN')}</Text>
          <Text style={haazriStyles.overlayText}>GPS is recorded with the photo</Text>
        </View>
      </View>
      {error ? <Text accessibilityLiveRegion="polite" style={haazriStyles.error}>{error}</Text> : null}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Take photo"
        onPress={() => void capture()}
        disabled={busy}
        style={({ pressed }) => [haazriStyles.shutter, (pressed || busy) && styles.dim]}
      >
        <Text style={haazriStyles.shutterText}>{busy ? 'Saving photo and GPS…' : 'Take photo'}</Text>
      </Pressable>
      <Button label="Cancel" onPress={onCancel} disabled={busy} />
    </Screen>
  );
}

export function describeCapture(capture: ShiftCapture): string {
  const time = new Date(capture.capturedAt).toLocaleString('en-IN');
  return `${time} · ${formatCoordinates({ latitude: capture.latitude, longitude: capture.longitude, accuracy: capture.accuracy, capturedAt: capture.capturedAt })}`;
}
