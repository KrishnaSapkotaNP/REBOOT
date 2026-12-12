import { PermissionsAndroid, Platform } from 'react-native';
import { isRecentPosition, parsePosition, type PositionFix } from '../utils/position';
import { MeshManager, type PacketStore } from './MeshManager';

export async function startNearbyRelay(
  store: PacketStore,
  onChange: () => Promise<void>,
  onError: (message: string) => void,
  onPeersChange: (peers: string[]) => void,
  onPosition: (peerId: string, position: PositionFix) => void,
) {
  if (Platform.OS !== 'android') throw new Error('Nearby relay requires Android.');
  const permissions = PermissionsAndroid.PERMISSIONS;
  const version = Number(Platform.Version);
  const required = version >= 31
    ? [permissions.BLUETOOTH_SCAN, permissions.BLUETOOTH_ADVERTISE, permissions.BLUETOOTH_CONNECT]
    : [permissions.ACCESS_COARSE_LOCATION, permissions.ACCESS_FINE_LOCATION];
  if (version >= 33) required.push(permissions.NEARBY_WIFI_DEVICES);
  const results = await PermissionsAndroid.requestMultiple(required);
  if (required.some(permission => results[permission] !== PermissionsAndroid.RESULTS.GRANTED)) {
    throw new Error('Allow Nearby devices permissions to start the relay.');
  }

  const nearby = await import('expo-nearby-connections').catch(() => {
    throw new Error('Use the REBOOT Android development build for nearby relay.');
  });
  const peers = new Set<string>();
  const discovered = new Set<string>();
  const retryAt = new Map<string, number>();
  const sending = new Set<string>();
  const mesh = new MeshManager(store);
  let active = true;

  async function flush(exclude?: string) {
    await Promise.all([...peers].filter(peer => peer !== exclude).map(async peer => {
      if (sending.has(peer)) return;
      sending.add(peer);
      let failed = false;
      try {
        await mesh.exchange({
          async send(packet) {
            if (!active || !peers.has(peer)) return;
            try {
              await nearby.sendText(peer, JSON.stringify(packet));
            } catch {
              failed = true;
            }
          },
        });
      } catch {
        failed = true;
      } finally {
        sending.delete(peer);
      }
      if (failed && active && peers.has(peer)) onError('A nearby transfer needs a retry. The relay will try again.');
    }));
  }

  async function sharePosition(position: PositionFix) {
    if (!active || !isRecentPosition(position)) return 0;
    const message = JSON.stringify({ type: 'reboot-position', position });
    const results = await Promise.allSettled([...peers].map(peer => nearby.sendText(peer, message)));
    return results.filter(result => result.status === 'fulfilled').length;
  }

  function retryDelay() {
    return 1_000 + Math.floor(Math.random() * 2_000);
  }

  function connectDiscoveredPeers() {
    if (!active) return;
    for (const peerId of discovered) {
      const now = Date.now();
      if (peers.has(peerId) || (retryAt.get(peerId) ?? 0) > now) continue;

      // The Android module reports when the request was sent. Some failed
      // handshakes are only logged natively, so retry if none completes.
      const deadline = now + 12_000 + retryDelay();
      retryAt.set(peerId, deadline);
      void nearby.requestConnection(peerId).catch(() => {
        if (active && retryAt.get(peerId) === deadline) retryAt.set(peerId, Date.now() + retryDelay());
      });
    }
  }

  const listeners = [
    nearby.onPeerFound(({ peerId }) => {
      if (!active || discovered.has(peerId)) return;
      discovered.add(peerId);
      if (!peers.has(peerId)) retryAt.set(peerId, Date.now() + retryDelay());
    }),
    nearby.onPeerLost(({ peerId }) => {
      discovered.delete(peerId);
      retryAt.delete(peerId);
    }),
    nearby.onInvitationReceived(({ peerId }) => {
      if (!active) return;
      const deadline = Date.now() + 12_000 + retryDelay();
      if (discovered.has(peerId)) retryAt.set(peerId, deadline);
      void nearby.acceptConnection(peerId).catch(() => {
        if (active && retryAt.get(peerId) === deadline) retryAt.set(peerId, Date.now() + retryDelay());
      });
    }),
    nearby.onConnected(({ peerId }) => {
      if (!active) return;
      retryAt.delete(peerId);
      peers.add(peerId);
      onPeersChange([...peers]);
      void flush();
    }),
    nearby.onDisconnected(({ peerId }) => {
      if (discovered.has(peerId)) retryAt.set(peerId, Date.now() + retryDelay());
      else retryAt.delete(peerId);
      peers.delete(peerId);
      onPeersChange([...peers]);
    }),
    nearby.onTextReceived(({ peerId, text }) => {
      if (!active || !peers.has(peerId) || text.length > 4096) return;
      let payload: unknown;
      try {
        payload = JSON.parse(text);
      } catch {
        return;
      }
      if (payload && typeof payload === 'object' && 'type' in payload && payload.type === 'reboot-position') {
        const fix = 'position' in payload ? parsePosition(payload.position) : undefined;
        if (fix && isRecentPosition(fix)) onPosition(peerId, fix);
        return;
      }
      void mesh.receive(payload).then(async saved => {
        if (saved && active) await Promise.all([onChange(), flush(peerId)]);
      }).catch(() => onError('Could not save a nearby emergency message or receipt.'));
    }),
  ];

  let retryTimer: ReturnType<typeof setInterval> | undefined;
  let connectionTimer: ReturnType<typeof setInterval> | undefined;

  async function stop() {
    if (!active) return;
    active = false;
    clearInterval(retryTimer);
    clearInterval(connectionTimer);
    listeners.forEach(unsubscribe => unsubscribe());
    await Promise.allSettled([nearby.stopDiscovery(), nearby.stopAdvertise()]);
    await nearby.disconnect();
  }

  try {
    await nearby.startAdvertise('REBOOT', nearby.Strategy.P2P_CLUSTER);
    await nearby.startDiscovery('REBOOT', nearby.Strategy.P2P_CLUSTER);
    connectionTimer = setInterval(connectDiscoveredPeers, 1_000);
    retryTimer = setInterval(() => void flush(), 20_000);
  } catch (error) {
    await stop().catch(() => undefined);
    throw error;
  }

  return { flush, sharePosition, stop };
}
