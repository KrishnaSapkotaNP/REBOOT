import { MAX_HOPS, verifyPacket, type MeshPacket } from './PacketVerifier';

export function nextHop<Packet extends MeshPacket>(packet: Packet): Packet | undefined {
  if (!verifyPacket(packet) || packet.hops >= MAX_HOPS) return;
  return { ...packet, hops: packet.hops + 1 };
}
