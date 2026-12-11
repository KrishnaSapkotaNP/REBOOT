import { useState } from 'react';
import { Linking, Platform, Pressable, Text, View } from 'react-native';
import { distanceMeters, formatCoordinates, formatMeters, type PositionFix } from '../utils/position';
import { styles } from './ui';

export function PositionDetails({ position, localPosition }: {
  position: PositionFix;
  localPosition?: PositionFix;
}) {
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
      {localPosition && (
        <Text style={styles.secondary}>
          About {formatMeters(distanceMeters(localPosition, position))} away · your GPS accuracy {formatMeters(localPosition.accuracy)}
        </Text>
      )}
      <Pressable accessibilityRole="link" onPress={() => void openMap()}>
        <Text style={[styles.secondary, { textDecorationLine: 'underline' }]}>Open coordinates in Maps</Text>
      </Pressable>
      {mapUnavailable && <Text accessibilityLiveRegion="polite" style={styles.secondary}>No map app could open these coordinates.</Text>}
    </View>
  );
}
