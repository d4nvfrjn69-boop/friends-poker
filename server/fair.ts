import { createHash, createHmac, randomBytes } from 'node:crypto';
import { deriveDeck, seedMessage, toHex } from '../shared/fairness.ts';

export const nodeHmac = (key: Uint8Array, msg: Uint8Array) => new Uint8Array(createHmac('sha256', key).update(msg).digest());
export const newServerSeed = () => toHex(new Uint8Array(randomBytes(32)));
export const commitOf = (seedHex: string) => createHash('sha256').update(Buffer.from(seedHex, 'hex')).digest('hex');

export function deckFor(serverSeed: string, table: string, handNo: number, clientSeeds: { seat: number; seed: string }[]) {
  return deriveDeck(nodeHmac, serverSeed, seedMessage(table, handNo, clientSeeds));
}

/**
 * Per-position card commitments (red-team 2026-12-14, Medium 1). For each deck position i:
 *   commit_i = hex(SHA-256(salt_i || uint8(card_i) || uint8(i)))
 * The list is published before the hand. After the hand only the positions of cards that were shown
 * (own + shown hole cards, dealt board cards) are opened, so folded cards and undealt cards stay hidden.
 */
export function positionCommitments(deck: number[]): { deck: number[]; salts: string[]; positionCommits: string[] } {
  const salts = deck.map(() => randomBytes(16).toString('hex'));
  const positionCommits = deck.map((card, i) => positionCommit(salts[i], card, i));
  return { deck: [...deck], salts, positionCommits };
}
export function positionCommit(saltHex: string, card: number, pos: number): string {
  return createHash('sha256').update(Buffer.concat([Buffer.from(saltHex, 'hex'), Buffer.from([card & 255, pos & 255])])).digest('hex');
}
