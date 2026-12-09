import { createHash, createHmac, randomBytes } from 'node:crypto';
import { deriveDeck, seedMessage, toHex } from '../shared/fairness.ts';

export const nodeHmac = (key: Uint8Array, msg: Uint8Array) => new Uint8Array(createHmac('sha256', key).update(msg).digest());
export const newServerSeed = () => toHex(new Uint8Array(randomBytes(32)));
export const commitOf = (seedHex: string) => createHash('sha256').update(Buffer.from(seedHex, 'hex')).digest('hex');

export function deckFor(serverSeed: string, table: string, handNo: number, clientSeeds: { seat: number; seed: string }[]) {
  return deriveDeck(nodeHmac, serverSeed, seedMessage(table, handNo, clientSeeds));
}
