import { randomUUID } from 'expo-crypto';
import { useEffect, useRef, useState } from 'react';
import { Platform, Text, View } from 'react-native';
import { EmergencyComposer } from '../components/EmergencyComposer';
import { EmergencyMessageCard } from '../components/EmergencyMessageCard';
import { HazardHistory } from '../components/HazardHistory';
import { PositionDetails } from '../components/PositionDetails';
import { Button, Screen, styles } from '../components/ui';
import { openMessageStore } from '../mesh/MessageStore';
import { MeshManager, type PacketStore } from '../mesh/MeshManager';
import { startNearbyRelay } from '../mesh/NearbyRelay';
import { isReceipt, isSosPacket, type EmergencyCategory, type MeshPacket, type SosPacket } from '../mesh/PacketVerifier';
import { simulateRelay } from '../mesh/RelayDemo';
import { requestLocation } from '../services/deviceLocation';
import { lookupIndiaHazards, type HazardLookup } from '../services/indiaHazards';
import {
  distanceMeters, isRecentPosition, type PositionFix,
} from '../utils/position';

export function SosScreen({ accountId, onSignOut, onOpenAccount }: {
  accountId: string;
  onSignOut?: () => Promise<void>;
  onOpenAccount?: () => void;
}) {
  const [store, setStore] = useState<PacketStore>();
  const [packets, setPackets] = useState<MeshPacket[]>([]);
  const [status, setStatus] = useState('Opening local outbox…');
  const [busy, setBusy] = useState(false);
  const [relayOn, setRelayOn] = useState(false);
  const [peerIds, setPeerIds] = useState<string[]>([]);
  const [peerPositions, setPeerPositions] = useState<Record<string, PositionFix>>({});
  const [localPosition, setLocalPosition] = useState<PositionFix>();
  const [hazards, setHazards] = useState<HazardLookup>();
  const [locationStatus, setLocationStatus] = useState('');
  const [checkingHazards, setCheckingHazards] = useState(false);
  const [volunteerInbox, setVolunteerInbox] = useState(false);
  const [now, setNow] = useState(Date.now);
  const relay = useRef<Awaited<ReturnType<typeof startNearbyRelay>> | null>(null);
  const active = useRef(false);

  useEffect(() => {
    active.current = true;
    async function load() {
      try {
        const localStore = await openMessageStore(accountId);
        const saved = await localStore.list();
        if (!active.current) return;
        setStore(localStore);
        setPackets(saved);
        setStatus('');
      } catch {
        if (active.current) setStatus('Could not open the local outbox.');
      }
    }
    void load();
    return () => {
      active.current = false;
      void relay.current?.stop().catch(() => undefined);
    };
  }, [accountId]);

  useEffect(() => {
    if (!localPosition && !relayOn && !packets.length) return;
    const timer = setInterval(() => setNow(Date.now()), 5_000);
    return () => clearInterval(timer);
  }, [localPosition, relayOn, packets.length]);

  async function updateLocation() {
    const fix = await requestLocation();
    setNow(Date.now());
    setLocalPosition(fix);
    return fix;
  }

  async function checkHazards() {
    if (busy || checkingHazards) return;
    setCheckingHazards(true);
    setHazards(undefined);
    setLocationStatus('Checking your location…');
    try {
      const fix = await updateLocation();
      setHazards(await lookupIndiaHazards(fix));
      setLocationStatus('');
    } catch (error) {
      setLocationStatus(error instanceof Error ? error.message : 'Could not get your current location.');
    } finally {
      setCheckingHazards(false);
    }
  }

  async function refreshMessages() {
    if (!store) return;
    const saved = await store.list();
    if (active.current) {
      setNow(Date.now());
      setPackets(saved);
    }
  }

  async function enableRelay() {
    if (relay.current || !store || Platform.OS !== 'android') return relay.current;
    const running = await startNearbyRelay(
      store,
      refreshMessages,
      setStatus,
      ids => {
        setPeerIds(ids);
        setPeerPositions(previous => Object.fromEntries(
          Object.entries(previous).filter(([id]) => ids.includes(id)),
        ));
      },
      (peerId, position) => {
        setNow(Date.now());
        setPeerPositions(previous => {
          if ((previous[peerId]?.capturedAt ?? 0) >= position.capturedAt) return previous;
          return { ...previous, [peerId]: position };
        });
      },
    );
    if (!active.current) {
      await running.stop();
      return null;
    }
    relay.current = running;
    setRelayOn(true);
    return running;
  }

  async function sendSos(category: EmergencyCategory, message: string, attachLocation: boolean) {
    if (!store || !message.trim() || busy) return false;
    setBusy(true);
    try {
      let position: PositionFix | undefined;
      let locationIssue = '';
      if (attachLocation) {
        setStatus('Getting a GPS fix…');
        try {
          position = await updateLocation();
        } catch {
          locationIssue = ' No GPS fix was available.';
        }
      }
      const packet: SosPacket = {
        version: 2, category, id: randomUUID(), createdAt: Date.now(), message, hops: 0, position,
      };
      if (!await new MeshManager(store).receive(packet)) throw new Error('Packet rejected');

      const queued = `Message queued. Waiting for volunteer acknowledgment.${locationIssue}`;
      setStatus(queued);
      await refreshMessages().catch(() => undefined);
      try {
        const running = await enableRelay();
        if (running) await running.flush();
        else setStatus(`${queued} Nearby relay requires Android.`);
      } catch (error) {
        const detail = error instanceof Error ? error.message : 'Start nearby relay to forward it.';
        setStatus(`${queued} ${detail}`);
      }
      return true;
    } catch {
      setStatus('Could not save the emergency message.');
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function runDemo() {
    const packet = packets.filter(isSosPacket).find(item => item.hops === 0);
    if (!packet || busy) return;
    setBusy(true);
    try {
      const { hops, acknowledged } = await simulateRelay(packet);
      setStatus(acknowledged
        ? `Simulation. A volunteer received the message in ${hops} hops and acknowledged it.`
        : 'Simulation. Message reached the volunteer while the acknowledgment stayed queued.');
    } catch {
      setStatus('The simulation could not relay this packet. Send a new message.');
    } finally {
      setBusy(false);
    }
  }

  async function toggleRelay() {
    if (!store || busy) return;
    setBusy(true);
    try {
      if (relay.current) {
        const running = relay.current;
        relay.current = null;
        setRelayOn(false);
        setPeerIds([]);
        setPeerPositions({});
        await running.stop();
        setStatus('Nearby relay stopped.');
      } else {
        await enableRelay();
        setStatus('Nearby relay active. Looking for REBOOT peers.');
      }
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Could not change nearby relay status.');
    } finally {
      setBusy(false);
    }
  }

  async function openVolunteerInbox() {
    if (busy || !store) return;
    setVolunteerInbox(true);
    if (relay.current || Platform.OS !== 'android') return;
    setBusy(true);
    try {
      await enableRelay();
      setStatus('Volunteer inbox listening for nearby emergency messages.');
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Start nearby relay to receive new messages.');
    } finally {
      setBusy(false);
    }
  }

  async function acknowledge(packet: SosPacket) {
    if (!store || busy) return;
    setBusy(true);
    try {
      if (!await new MeshManager(store).acknowledge(packet)) {
        await refreshMessages();
        return;
      }
      setStatus('Acknowledgment saved for relay back to the sender.');
      await refreshMessages();
      await relay.current?.flush();
    } catch {
      setStatus('Could not record the acknowledgment.');
    } finally {
      setBusy(false);
    }
  }

  async function getMyLocation() {
    setBusy(true);
    setStatus('Getting a GPS fix…');
    try {
      await updateLocation();
      setStatus('Current location available on this phone.');
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Could not get your current location.');
    } finally {
      setBusy(false);
    }
  }

  async function shareNearbyLocation() {
    if (!relay.current || busy || peerIds.length === 0) return;
    setBusy(true);
    try {
      const fix = await updateLocation();
      const sent = await relay.current?.sharePosition(fix);
      setStatus(sent
        ? `Location sent to ${sent} nearby ${sent === 1 ? 'device' : 'devices'}.`
        : 'Could not share your location. Check nearby connections and try again.');
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Could not get your current location.');
    } finally {
      setBusy(false);
    }
  }

  async function leave() {
    if (busy || !onSignOut) return;
    setBusy(true);
    try {
      await onSignOut();
    } catch {
      setStatus('Could not sign out. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  const outgoing = packets.filter(isSosPacket).filter(item => item.hops === 0);
  const incoming = packets.filter(isSosPacket).filter(item => item.hops > 0);
  const receipts = new Map(packets.filter(isReceipt).map(receipt => [receipt.sosId, receipt]));
  const currentFix = localPosition && isRecentPosition(localPosition, now) ? localPosition : undefined;
  const nearbyPositions = peerIds.flatMap(peerId => {
    const fix = peerPositions[peerId];
    if (!fix || !isRecentPosition(fix, now)) return [];
    const distance = currentFix ? distanceMeters(currentFix, fix) : undefined;
    return [{ peerId, fix, distance }];
  }).sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0));

  return (
    <Screen>
      <Text style={styles.heading}>Offline SOS</Text>
      <View style={styles.panel}>
        <EmergencyComposer ready={!!store} busy={busy} onSend={sendSos} />
        <Button label="Get my GPS location" onPress={() => void getMyLocation()} disabled={busy} />
        {currentFix && <PositionDetails position={currentFix} />}
      </View>
      {status ? <Text accessibilityLiveRegion="polite" style={styles.secondary}>{status}</Text> : null}

      {volunteerInbox ? (
        <>
          <View style={styles.row}>
            <Text style={styles.heading}>Volunteer inbox</Text>
            <Button label="Close" onPress={() => setVolunteerInbox(false)} disabled={busy} />
          </View>
          {!incoming.length && <Text style={styles.secondary}>Waiting for nearby emergency messages.</Text>}
          {incoming.map(packet => (
            <EmergencyMessageCard
              key={packet.id}
              packet={packet}
              receipt={receipts.get(packet.id)}
              now={now}
              position={currentFix}
              busy={busy}
              onAcknowledge={() => void acknowledge(packet)}
            />
          ))}
        </>
      ) : (
        <Button label="Open volunteer inbox" onPress={() => void openVolunteerInbox()} disabled={busy || !store} />
      )}

      {Platform.OS === 'android' && (
        <>
          <Text style={styles.heading}>Nearby devices</Text>
          <View style={styles.panel}>
            <Button
              label={relayOn ? 'Stop nearby relay' : 'Start nearby relay'}
              onPress={() => void toggleRelay()}
              disabled={!store || busy}
            />
            {relayOn && (
              <>
                <Text style={styles.secondary}>{peerIds.length} connected</Text>
                <Button
                  label="Send my current location to peers"
                  onPress={() => void shareNearbyLocation()}
                  disabled={busy || peerIds.length === 0}
                />
                {peerIds.length > 0 && nearbyPositions.length === 0 &&
                  <Text style={styles.secondary}>Waiting for a recent location from a connected device.</Text>}
                {nearbyPositions.length > 0 && !currentFix &&
                  <Button label="Use my location to estimate distance" onPress={() => void getMyLocation()} disabled={busy} />}
                {nearbyPositions.map(({ peerId, fix }) => (
                  <View key={peerId}>
                    <Text style={styles.label}>Device {peerId}</Text>
                    <PositionDetails position={fix} localPosition={currentFix} />
                  </View>
                ))}
              </>
            )}
          </View>
        </>
      )}

      <Text style={styles.heading}>Sent messages</Text>
      {!outgoing.length && <Text style={styles.secondary}>No messages queued yet.</Text>}
      {outgoing.map(packet => (
        <EmergencyMessageCard
          key={packet.id}
          packet={packet}
          receipt={receipts.get(packet.id)}
          now={now}
          busy={busy}
        />
      ))}
      {outgoing.length > 0 && <Button label="Simulate two-hop relay" onPress={() => void runDemo()} disabled={busy} />}

      <Text style={styles.heading}>Local hazard history</Text>
      <View style={styles.panel}>
        <Text style={styles.secondary}>Use your location to check which hazards have been recorded repeatedly in your area in India.</Text>
        <Button label="Use my location" onPress={() => void checkHazards()} disabled={busy || checkingHazards} />
        {locationStatus ? <Text accessibilityLiveRegion="polite" style={styles.secondary}>{locationStatus}</Text> : null}
        {hazards && <HazardHistory result={hazards} />}
      </View>

      {onOpenAccount && <Button label="Sign in or create an account" onPress={onOpenAccount} disabled={busy} />}
      {onSignOut && <Button label="Sign out" onPress={() => void leave()} disabled={busy} />}
    </Screen>
  );
}
