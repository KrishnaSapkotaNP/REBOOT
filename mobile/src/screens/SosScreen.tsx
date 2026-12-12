import { randomUUID } from 'expo-crypto';
import { useEffect, useRef, useState } from 'react';
import { Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { EmergencyComposer } from '../components/EmergencyComposer';
import { EmergencyMessageCard } from '../components/EmergencyMessageCard';
import { HomeWageCard } from '../components/HomeWageCard';
import type { Section } from '../components/SectionTabs';
import { HazardHistory } from '../components/HazardHistory';
import { LivelihoodRequests } from '../components/LivelihoodRequests';
import { ReliefProgress } from '../components/ReliefProgress';
import { ProxyComposer } from '../components/ProxyComposer';
import { PositionDetails } from '../components/PositionDetails';
import { Button, Screen, styles } from '../components/ui';
import { openMessageStore } from '../mesh/MessageStore';
import { MeshManager, type PacketStore } from '../mesh/MeshManager';
import { startNearbyRelay } from '../mesh/NearbyRelay';
import { MAX_AGE_MS, isReceipt, isSosPacket, type EmergencyCategory, type MeshPacket, type SosPacket } from '../mesh/PacketVerifier';
import { simulateRelay } from '../mesh/RelayDemo';
import { requestLocation } from '../services/deviceLocation';
import { callHelpline, forwardProxyReport, helplineNumber, readProxyMessage, reliefDeskUrl, reliefWebUrl } from '../services/reliefDesk';
import { lookupIndiaHazards, type HazardLookup } from '../services/indiaHazards';
import {
  distanceMeters, isRecentPosition, type PositionFix,
} from '../utils/position';

export function SosScreen({ displayName, section, onSectionChange, accountId, reliefToken, onSignOut, onOpenAccount }: {
  displayName: string;
  section: Section;
  onSectionChange: (section: Section) => void;
  accountId: string;
  reliefToken?: string;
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
  const [proxyOpen, setProxyOpen] = useState(false);
  const [forwarded, setForwarded] = useState<Set<string>>(() => new Set());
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

  async function dialHelpline() {
    try {
      await callHelpline();
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Could not open the phone dialer.');
    }
  }

  async function sendToDesk(packet: SosPacket) {
    if (!reliefToken || busy) return;
    setBusy(true);
    try {
      await forwardProxyReport(packet, reliefToken);
      setForwarded(previous => new Set(previous).add(packet.id));
      setStatus('Proxy report saved in the relief desk.');
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Could not send the proxy report.');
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


  const latest = outgoing[0];
  const latestStatus = latest
    ? receipts.has(latest.id)
      ? 'Volunteer acknowledged'
      : now >= latest.createdAt + MAX_AGE_MS ? 'Relay window ended' : 'Waiting for a volunteer'
    : 'No SOS messages sent';
  const relayState = Platform.OS !== 'android'
    ? 'Android relay'
    : relayOn ? 'Offline mesh active' : 'Offline mesh paused';
  const feedback = status ? <Text accessibilityLiveRegion="polite" style={styles.secondary}>{status}</Text> : null;

  return (
    <>
      <View style={section === 'sos' ? dashboard.page : dashboard.hidden}>
        <Screen tabbed header={
          <View style={dashboard.header}>
            <View style={dashboard.brand}>
              <Text accessible={false} style={dashboard.brandIcon}>⌂</Text>
              <Text style={dashboard.brandLabel}>REBOOT</Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Profile and help for ${displayName}`}
              onPress={() => onSectionChange('help')}
              style={({ pressed }) => [dashboard.profile, pressed && styles.dim]}
            >
              <Text numberOfLines={1} style={dashboard.profileName}>{displayName}</Text>
            </Pressable>
          </View>
        }>
          <Pressable
            accessibilityRole="button"
            accessibilityHint="Opens nearby relay controls"
            onPress={() => onSectionChange('relay')}
            style={({ pressed }) => [dashboard.meshCard, pressed && styles.dim]}
          >
            <View style={dashboard.meshRow}>
              <View style={[dashboard.dot, relayOn && dashboard.dotActive]} />
              <Text style={[dashboard.meshTitle, relayOn && dashboard.meshLive, styles.grow]}>{relayState}</Text>
              <Text style={dashboard.chevron}>›</Text>
            </View>
            <Text style={dashboard.meshDetail}>
              {relayOn ? `${peerIds.length} connected ${peerIds.length === 1 ? 'phone' : 'phones'}` : 'Open relay controls'}
            </Text>
          </Pressable>

          <View style={[styles.panel, dashboard.sosCard]}>
            <Text accessibilityRole="header" style={dashboard.emergency}>Emergency SOS</Text>
            <EmergencyComposer ready={!!store} busy={busy} onSend={sendSos} />
            {feedback}
          </View>

          {section === 'sos' && <HomeWageCard accountId={accountId} onOpen={() => onSectionChange('haazri')} />}

          <View style={dashboard.supportCards}>
            <View style={[styles.panel, dashboard.supportCard]}>
              <Text accessibilityRole="header" style={styles.label}>Relief &amp; recovery</Text>
              <View style={dashboard.supportRow}>
                <View style={[dashboard.dot, latest && receipts.has(latest.id) && dashboard.dotActive]} />
                <Text style={[styles.secondary, styles.grow]}>{latestStatus}</Text>
              </View>
              <Button label="View recovery" onPress={() => onSectionChange('recovery')} />
            </View>
            <View style={[styles.panel, dashboard.supportCard]}>
              <Text accessibilityRole="header" style={styles.label}>Helpline &amp; proxy</Text>
              {helplineNumber
                ? <Button label="Call REBOOT helpline" onPress={() => void dialHelpline()} />
                : <Text style={styles.secondary}>Helpline setup pending</Text>}
              <Button label="Local volunteer proxy" onPress={() => { setProxyOpen(true); onSectionChange('recovery'); }} />
            </View>
          </View>
          <View style={dashboard.shortcuts}>
            <Pressable
              accessibilityRole="button"
              onPress={() => onSectionChange('help')}
              style={({ pressed }) => [styles.panel, dashboard.shortcut, pressed && styles.dim]}
            >
              <Text style={dashboard.shortcutLabel}>Profile &amp; help</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              disabled={busy || !store}
              onPress={() => { onSectionChange('relay'); void openVolunteerInbox(); }}
              style={({ pressed }) => [styles.panel, dashboard.shortcut, (pressed || busy || !store) && styles.dim]}
            >
              <Text style={dashboard.shortcutLabel}>Volunteer inbox</Text>
            </Pressable>
          </View>
        </Screen>
      </View>

      {section === 'relay' && (
        <Screen tabbed>
          <Text accessibilityRole="header" style={styles.heading}>SOS Relay</Text>
          {feedback}
          {Platform.OS === 'android' ? (
            <View style={styles.panel}>
              <Text style={styles.label}>{relayState}</Text>
              <Button
                label={relayOn ? 'Stop nearby relay' : 'Start nearby relay'}
                onPress={() => void toggleRelay()}
                disabled={!store || busy}
              />
              {relayOn && (
                <>
                  <Text style={styles.secondary}>{peerIds.length} connected {peerIds.length === 1 ? 'phone' : 'phones'}</Text>
                  <Button
                    label="Share my location with nearby phones"
                    onPress={() => void shareNearbyLocation()}
                    disabled={busy || peerIds.length === 0}
                  />
                  {peerIds.length > 0 && nearbyPositions.length === 0 &&
                    <Text style={styles.secondary}>Waiting for a recent location from a connected phone.</Text>}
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
          ) : (
            <Text style={styles.secondary}>Nearby relay is available on Android.</Text>
          )}

          {volunteerInbox ? (
            <>
              <View style={styles.row}>
                <Text accessibilityRole="header" style={[styles.label, styles.grow]}>Volunteer inbox</Text>
                <Button label="Close inbox" onPress={() => setVolunteerInbox(false)} disabled={busy} />
              </View>
              {!incoming.length && <Text style={styles.secondary}>Waiting for nearby emergency messages.</Text>}
              {incoming.map(packet => (
                <View key={packet.id} style={dashboard.inboxItem}>
                  <EmergencyMessageCard
                    packet={packet}
                    receipt={receipts.get(packet.id)}
                    now={now}
                    position={currentFix}
                    busy={busy}
                    onAcknowledge={() => void acknowledge(packet)}
                  />
                  {reliefDeskUrl && reliefToken && readProxyMessage(packet.message) && (
                    <Button
                      label={forwarded.has(packet.id) ? 'Sent to relief desk' : 'Forward proxy report to relief desk'}
                      onPress={() => void sendToDesk(packet)}
                      disabled={busy || forwarded.has(packet.id)}
                    />
                  )}
                </View>
              ))}
            </>
          ) : (
            <Button label="Open volunteer inbox" onPress={() => void openVolunteerInbox()} disabled={busy || !store} />
          )}

          <Text accessibilityRole="header" style={styles.label}>Sent messages</Text>
          {!outgoing.length && <Text style={styles.secondary}>No messages queued yet.</Text>}
          {outgoing.map(packet => (
            <EmergencyMessageCard key={packet.id} packet={packet} receipt={receipts.get(packet.id)} now={now} busy={busy} />
          ))}
          {outgoing.length > 0 && <Button label="Simulate two-hop relay" onPress={() => void runDemo()} disabled={busy} />}
        </Screen>
      )}

      {section === 'recovery' && (
        <Screen tabbed>
          <Text accessibilityRole="header" style={styles.heading}>Relief &amp; recovery</Text>
          {feedback}
          <View style={styles.panel}>
            <Text accessibilityRole="header" style={styles.label}>Get help</Text>
            {helplineNumber && <Button label="Call REBOOT helpline" onPress={() => void dialHelpline()} />}
            <Button label={proxyOpen ? 'Close proxy report' : 'Report for someone else'}
              onPress={() => setProxyOpen(!proxyOpen)} disabled={busy} />
            {reliefWebUrl && <Button label="Open staff relief desk" onPress={() => {
              void Linking.openURL(reliefWebUrl).catch(() => setStatus('Could not open the relief desk.'));
            }} />}
          </View>
          {proxyOpen && <ProxyComposer ready={!!store} busy={busy} onSend={message => sendSos('other', message, false)} />}
          {reliefDeskUrl && reliefToken && <LivelihoodRequests key={`livelihood-${accountId}`} token={reliefToken} />}
          {reliefDeskUrl && !reliefToken && onOpenAccount && (
            <View style={styles.panel}>
              <Text accessibilityRole="header" style={styles.label}>Get back to work</Text>
              <Text style={styles.secondary}>Sign in to request work supplies and track their status.</Text>
              <Button label="Sign in for work supply requests" onPress={onOpenAccount} disabled={busy} />
            </View>
          )}
          {reliefDeskUrl && reliefToken && <ReliefProgress key={accountId} token={reliefToken} />}
          {reliefDeskUrl && !reliefToken && onOpenAccount && (
            <Button label="Staff sign-in for relief assignments" onPress={onOpenAccount} disabled={busy} />
          )}
          <Text accessibilityRole="header" style={styles.label}>My SOS and proxy reports</Text>
          {!outgoing.length && <Text style={styles.secondary}>No reports saved on this phone.</Text>}
          {outgoing.map(packet => (
            <EmergencyMessageCard key={packet.id} packet={packet} receipt={receipts.get(packet.id)} now={now} busy={busy} />
          ))}
        </Screen>
      )}

      {section === 'help' && (
        <Screen tabbed>
          <Text accessibilityRole="header" style={styles.heading}>Profile &amp; help</Text>
          <View style={styles.panel}>
            <Text style={styles.label}>{displayName}</Text>
            {onOpenAccount && <Button label="Sign in or create an account" onPress={onOpenAccount} disabled={busy} />}
            {onSignOut && <Button label="Sign out" onPress={() => void leave()} disabled={busy} />}
          </View>
          {feedback}
          <View style={styles.panel}>
            <Text accessibilityRole="header" style={styles.label}>My location</Text>
            <Button label="Check my GPS location" onPress={() => void getMyLocation()} disabled={busy} />
            {currentFix && <PositionDetails position={currentFix} />}
          </View>
          <View style={styles.panel}>
            <Text accessibilityRole="header" style={styles.label}>Local hazard history</Text>
            <Text style={styles.secondary}>See which hazards have been recorded repeatedly in your area in India.</Text>
            <Button label="Check hazards near me" onPress={() => void checkHazards()} disabled={busy || checkingHazards} />
            {locationStatus ? <Text accessibilityLiveRegion="polite" style={styles.secondary}>{locationStatus}</Text> : null}
            {hazards && <HazardHistory result={hazards} />}
          </View>
        </Screen>
      )}
    </>
  );
}

const dashboard = StyleSheet.create({
  page: { flex: 1 },
  hidden: { display: 'none' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 60, paddingHorizontal: 16, paddingVertical: 8, gap: 10 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  brandIcon: { color: '#A8BED2', fontSize: 28, lineHeight: 32 },
  brandLabel: { color: '#F5F8FF', fontSize: 21, fontWeight: '900', letterSpacing: 0.6 },
  profile: { flexShrink: 1, minHeight: 44, paddingHorizontal: 12, paddingVertical: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: '#233447', borderColor: '#4B5F75', borderWidth: 1, borderRadius: 24 },
  profileName: { color: '#E0EAF8', fontSize: 13, fontWeight: '700' },
  meshCard: { borderRadius: 13, borderWidth: 1, borderColor: '#337C7C', backgroundColor: '#17353E', paddingHorizontal: 14, paddingVertical: 9, gap: 1 },
  meshRow: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  dot: { width: 9, height: 9, borderRadius: 5, backgroundColor: '#ABBCDA' },
  dotActive: { backgroundColor: '#54E0C8' },
  meshTitle: { color: '#E1EDF5', fontSize: 16, fontWeight: '800' },
  meshLive: { color: '#6DE6D2' },
  meshDetail: { paddingLeft: 18, color: '#B0C6CF', fontSize: 13, lineHeight: 19 },
  chevron: { color: '#8CCBC7', fontSize: 26, lineHeight: 27 },
  sosCard: { borderColor: '#5B414C', backgroundColor: '#202A3B' },
  emergency: { color: '#FFA096', fontSize: 21, fontWeight: '900', textAlign: 'center' },
  supportCards: { flexDirection: 'row', flexWrap: 'wrap', gap: 9 },
  supportCard: { flexGrow: 1, flexBasis: 146, minWidth: 0 },
  inboxItem: { gap: 7 },
  supportRow: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  shortcuts: { flexDirection: 'row', gap: 9 },
  shortcut: { flex: 1, minHeight: 49, padding: 10, justifyContent: 'center' },
  shortcutLabel: { color: '#E1EBFA', fontSize: 14, fontWeight: '700', textAlign: 'center' },
});
