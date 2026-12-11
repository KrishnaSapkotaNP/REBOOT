import * as Location from 'expo-location';
import { isRecentPosition, parsePosition, type PositionFix } from '../utils/position';

const FIX_TIMEOUT_MS = 45_000;
const RECENT_CACHE_MS = 30_000;
let pendingLocation: Promise<PositionFix> | undefined;

export function toPositionFix(location: Location.LocationObject): PositionFix | undefined {
  const { latitude, longitude, accuracy } = location.coords;
  return parsePosition({ latitude, longitude, accuracy, capturedAt: location.timestamp });
}

function waitForPosition(): Promise<PositionFix> {
  return new Promise((resolve, reject) => {
    let subscription: Location.LocationSubscription | undefined;
    let finished = false;
    let bestFix: PositionFix | undefined;

    function finish(result: PositionFix | Error) {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      subscription?.remove();
      if (result instanceof Error) reject(result);
      else resolve(result);
    }

    const timer = setTimeout(() => {
      finish(bestFix ?? new Error('No recent GPS fix. Try again in a spot with a clearer view of the sky.'));
    }, FIX_TIMEOUT_MS);

    void Location.watchPositionAsync(
      { accuracy: Location.Accuracy.High, mayShowUserSettingsDialog: false },
      reading => {
        const fix = toPositionFix(reading);
        if (!fix || !isRecentPosition(fix) || fix.capturedAt < Date.now() - RECENT_CACHE_MS) return;
        if (!bestFix || fix.accuracy < bestFix.accuracy ||
            (fix.accuracy === bestFix.accuracy && fix.capturedAt > bestFix.capturedAt)) bestFix = fix;
        if (fix.accuracy <= 10) finish(fix);
      },
      reason => finish(new Error(reason)),
    ).then(watch => {
      if (finished) watch.remove();
      else subscription = watch;
    }).catch(error => finish(error instanceof Error ? error : new Error('Could not start location services.')));
  });
}

async function acquireLocation(): Promise<PositionFix> {
  const permission = await Location.requestForegroundPermissionsAsync();
  if (!permission.granted) throw new Error('Allow location access in your phone settings to use this feature.');
  if (!await Location.hasServicesEnabledAsync()) throw new Error('Turn on location services and try again.');

  const cached = await Location.getLastKnownPositionAsync({
    maxAge: RECENT_CACHE_MS,
    requiredAccuracy: 10,
  }).catch(() => null);
  const fix = cached ? toPositionFix(cached) : undefined;
  if (fix && fix.accuracy <= 10 && isRecentPosition(fix) && fix.capturedAt >= Date.now() - 10_000) return fix;
  return waitForPosition();
}

export function requestLocation(): Promise<PositionFix> {
  pendingLocation ??= acquireLocation().finally(() => {
    pendingLocation = undefined;
  });
  return pendingLocation;
}
