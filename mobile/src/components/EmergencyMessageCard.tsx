import { Text, View } from 'react-native';
import { EMERGENCIES, MAX_AGE_MS, type SosPacket, type VolunteerReceipt } from '../mesh/PacketVerifier';
import type { PositionFix } from '../utils/position';
import { PositionDetails } from './PositionDetails';
import { Button, styles } from './ui';

export function EmergencyMessageCard({ packet, receipt, now, position, onAcknowledge, busy }: {
  packet: SosPacket;
  receipt?: VolunteerReceipt;
  now: number;
  position?: PositionFix;
  onAcknowledge?: () => void;
  busy: boolean;
}) {
  const expired = now >= packet.createdAt + MAX_AGE_MS;
  const outgoing = packet.hops === 0;

  return (
    <View style={styles.panel}>
      <Text style={styles.label}>{packet.category ? EMERGENCIES[packet.category] : 'Emergency message'}</Text>
      <Text selectable style={styles.label}>{packet.message}</Text>
      <Text style={styles.secondary}>{new Date(packet.createdAt).toLocaleString()}</Text>
      {outgoing && (
        <Text style={styles.secondary}>
          {receipt ? 'Volunteer acknowledgment received' : expired ? 'Relay window ended' : 'Waiting for volunteer acknowledgment'}
        </Text>
      )}
      {!outgoing && receipt && <Text style={styles.secondary}>Receipt acknowledged</Text>}
      {packet.position && <PositionDetails position={packet.position} localPosition={position} />}
      {onAcknowledge && !receipt && !expired && (
        <Button label="Acknowledge receipt" onPress={onAcknowledge} disabled={busy} />
      )}
    </View>
  );
}
