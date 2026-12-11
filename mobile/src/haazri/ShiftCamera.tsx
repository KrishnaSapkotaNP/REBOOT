import { CameraView, useCameraPermissions } from 'expo-camera';
import * as FileSystem from 'expo-file-system/legacy';
import { useEffect, useRef, useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { captureRef } from 'react-native-view-shot';
import { Button, Screen, styles } from '../components/ui';
import { requestLocation } from '../services/deviceLocation';
import { formatCoordinates, type PositionFix } from '../utils/position';
import type { ShiftCapture } from './ledger';
import { haazriStyles } from './styles';

type Props = {
  title: string;
  /** Short label printed on the photo, e.g. "Start" or "End". */
  stampLabel: string;
  /** Worksite name printed on the photo. */
  site: string;
  /** Called after the photo, GPS fix and time are taken together. */
  onCaptured: (capture: ShiftCapture) => void;
  onCancel: () => void;
};

type Pending = { uri: string; width: number; height: number; fix: PositionFix; capturedAt: number };

/**
 * Live camera only: the picture is taken from the preview, never picked from
 * the gallery. The photo, GPS fix and time are captured in one step, then the
 * site, date, time and GPS are printed onto the photo before it is saved.
 */
export function ShiftCamera({ title, stampLabel, site, onCaptured, onCancel }: Props) {
  const [permission, requestPermission] = useCameraPermissions();
  const camera = useRef<CameraView>(null);
  const stampView = useRef<View>(null);
  const stamping = useRef(false);
  const [now, setNow] = useState(Date.now());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [pending, setPending] = useState<Pending>();

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  async function capture() {
    if (busy || !camera.current) return;
    setBusy(true);
    setError('');
    try {
      const photo = await camera.current.takePictureAsync({ quality: 0.8, shutterSound: false });
      if (!photo?.uri) throw new Error('The photo could not be taken. Try again.');
      const fix = await requestLocation().catch(() => null);
      if (!fix) throw new Error('GPS is not available. Turn on location and tap Take photo again.');
      // The stamped view below renders this photo; saving continues once it has loaded.
      stamping.current = false;
      setPending({ uri: photo.uri, width: photo.width, height: photo.height, fix, capturedAt: Date.now() });
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not take the photo. Try again.');
      setBusy(false);
    }
  }

  async function saveStamped() {
    if (!pending || stamping.current) return;
    stamping.current = true;
    try {
      // Print site, date, time and GPS onto the image. If that fails, keep the
      // plain photo: the same details are still saved alongside it.
      let source = pending.uri;
      try {
        source = await captureRef(stampView, { format: 'jpg', quality: 0.85, result: 'tmpfile' });
      } catch {
        setError('Could not print the details on the photo. The photo is saved with them alongside.');
      }
      const directory = `${FileSystem.documentDirectory}haazri-photos/`;
      await FileSystem.makeDirectoryAsync(directory, { intermediates: true }).catch(() => undefined);
      const savedUri = `${directory}${pending.capturedAt}.jpg`;
      await FileSystem.copyAsync({ from: source, to: savedUri });
      onCaptured({
        photoUri: savedUri,
        latitude: pending.fix.latitude,
        longitude: pending.fix.longitude,
        accuracy: pending.fix.accuracy,
        capturedAt: pending.capturedAt,
      });
    } catch {
      setError('Could not save the photo. Try again.');
      setPending(undefined);
      setBusy(false);
      stamping.current = false;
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
      {pending ? (
        <View
          ref={stampView}
          collapsable={false}
          style={[haazriStyles.stampFrame, { aspectRatio: pending.width / pending.height || 3 / 4 }]}
        >
          <Image
            source={{ uri: pending.uri }}
            style={StyleSheet.absoluteFill}
            onLoad={() => void saveStamped()}
            onError={() => void saveStamped()}
          />
          <PhotoStamp label={stampLabel} site={site} fix={pending.fix} capturedAt={pending.capturedAt} />
        </View>
      ) : (
        <View style={haazriStyles.cameraFrame}>
          <CameraView ref={camera} style={haazriStyles.cameraPreview} facing="back" />
          <View style={haazriStyles.cameraOverlay} pointerEvents="none">
            <Text style={haazriStyles.overlayText}>{site}</Text>
            <Text style={haazriStyles.overlayText}>{new Date(now).toLocaleString('en-IN')}</Text>
            <Text style={haazriStyles.overlayText}>GPS is printed on the photo</Text>
          </View>
        </View>
      )}
      {error ? <Text accessibilityLiveRegion="polite" style={haazriStyles.error}>{error}</Text> : null}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Take photo"
        onPress={() => void capture()}
        disabled={busy}
        style={({ pressed }) => [haazriStyles.shutter, (pressed || busy) && styles.dim]}
      >
        <Text style={haazriStyles.shutterText}>{busy ? 'Saving photo with GPS…' : 'Take photo'}</Text>
      </Pressable>
      <Button label="Cancel" onPress={onCancel} disabled={busy} />
    </Screen>
  );
}

/** The strip printed onto the saved photo. */
function PhotoStamp({ label, site, fix, capturedAt }: { label: string; site: string; fix: PositionFix; capturedAt: number }) {
  return (
    <View style={haazriStyles.stampBar}>
      <Text style={haazriStyles.stampTitle}>{label} · {site}</Text>
      <Text style={haazriStyles.stampText}>{new Date(capturedAt).toLocaleString('en-IN')}</Text>
      <Text style={haazriStyles.stampText}>GPS {formatCoordinates(fix)} · ±{Math.round(fix.accuracy)} m</Text>
    </View>
  );
}

export function describeCapture(capture: ShiftCapture): string {
  const time = new Date(capture.capturedAt).toLocaleString('en-IN');
  return `${time} · ${formatCoordinates({ latitude: capture.latitude, longitude: capture.longitude, accuracy: capture.accuracy, capturedAt: capture.capturedAt })}`;
}
