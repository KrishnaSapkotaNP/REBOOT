import { MeshManager, type PacketStore } from './MeshManager';
import { isReceipt, isSosPacket, packetKey, type MeshPacket, type SosPacket } from './PacketVerifier';

function demoNode() {
  const inbox = new Map<string, MeshPacket>();
  const store: PacketStore = {
    async save(packet) {
      const key = packetKey(packet);
      const previous = inbox.get(key);
      if (previous && previous.hops <= packet.hops) return false;
      inbox.set(key, packet);
      return true;
    },
    async list() {
      return [...inbox.values()];
    },
  };
  return { store, mesh: new MeshManager(store) };
}

async function transfer(from: MeshManager, to: MeshManager) {
  await from.exchange({
    async send(outgoing) {
      await to.receive(outgoing);
    },
  });
}

export async function simulateRelay(packet: SosPacket) {
  const source = demoNode();
  const relay = demoNode();
  const volunteer = demoNode();
  await source.mesh.receive(packet);
  await transfer(source.mesh, relay.mesh);
  await transfer(relay.mesh, volunteer.mesh);

  const received = (await volunteer.store.list()).find(isSosPacket);
  if (!received) throw new Error('The packet expired or reached its hop limit.');

  await volunteer.mesh.acknowledge(received);
  await transfer(volunteer.mesh, relay.mesh);
  await transfer(relay.mesh, source.mesh);
  const acknowledged = (await source.store.list()).some(item => isReceipt(item) && item.sosId === packet.id);
  return { hops: received.hops - packet.hops, acknowledged };
}
