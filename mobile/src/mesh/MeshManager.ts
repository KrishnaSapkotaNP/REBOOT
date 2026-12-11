import { parsePosition } from '../utils/position';
import { nextHop } from './PacketRouter';
import { isReceipt, verifyPacket, type MeshPacket, type SosPacket } from './PacketVerifier';

export interface PacketStore {
  save(packet: MeshPacket): Promise<boolean>;
  list(): Promise<MeshPacket[]>;
}

export interface PacketTransport {
  send(packet: MeshPacket): Promise<void>;
}

export class MeshManager {
  constructor(private store: PacketStore) {}

  async receive(value: unknown): Promise<boolean> {
    if (!verifyPacket(value)) return false;
    const { version, createdAt, hops } = value;
    if (isReceipt(value)) {
      return this.store.save({
        type: value.type, version: 2, sosId: value.sosId.toLowerCase(), createdAt, hops,
      });
    }
    const shared = {
      id: value.id.toLowerCase(), createdAt, message: value.message, hops,
      position: parsePosition(value.position),
    };
    return this.store.save(version === 2
      ? { ...shared, version, category: value.category }
      : { ...shared, version });
  }

  async acknowledge(packet: SosPacket): Promise<boolean> {
    if (packet.hops === 0 || !verifyPacket(packet)) return false;
    return this.receive({
      type: 'reboot-receipt', version: 2, sosId: packet.id, createdAt: Date.now(), hops: 0,
    });
  }

  async exchange(transport: PacketTransport): Promise<void> {
    for (const packet of await this.store.list()) {
      const outgoing = nextHop(packet);
      if (outgoing) await transport.send(outgoing);
    }
  }
}
