import { useState } from 'react';
import { Linking, Platform, Pressable, Text, View } from 'react-native';
import { distanceMeters, formatCoordinates, formatMeters, type PositionFix } from '../utils/position';
import { styles } from './ui';

export function PositionDetails({ position, localPosition }: {
  position: PositionFix;
  localPosition?: PositionFix;
}) {
  const distance = localPosition ? distanceMeters(localPosition, position) : undefined;
  const uncertainty = localPosition ? localPosition.accuracy + position.accuracy : undefined;
  const [mapUnavailable, setMapUnavailable] = useState(false);

  async function openMap() {
    const point = `${position.latitude},${position.longitude}`;
    const url = Platform.OS === 'android' ? `geo:${point}?q=${point}` : `https://maps.apple.com/?ll=${point}`;
    try {
      await Linking.openURL(url);
      setMapUnavailable(false);
    } catch {
      setMapUnavailable(true);
    }
  }

  return (
    <View style={{ gap: 4 }}>
      <Text selectable style={styles.secondary}>{formatCoordinates(position)} · GPS accuracy {formatMeters(position.accuracy)}</Text>
      <Text style={styles.secondary}>Recorded {new Date(position.capturedAt).toLocaleString()}</Text>
      {distance !== undefined && uncertainty !== undefined && (
        <Text style={styles.secondary}>
          {distance <= uncertainty
            ? `Distance unclear · GPS uncertainty is about ${formatMeters(uncertainty)}`
            : `About ${formatMeters(Math.round(distance / 5) * 5)} away · GPS uncertainty about ${formatMeters(uncertainty)}`}
        </Text>
      )}
      <Pressable accessibilityRole="link" onPress={() => void openMap()}>
        <Text style={[styles.secondary, { textDecorationLine: 'underline' }]}>Open coordinates in Maps</Text>
      </Pressable>
      {mapUnavailable && <Text accessibilityLiveRegion="polite" style={styles.secondary}>No map app could open these coordinates.</Text>}
    </View>
  );
}
