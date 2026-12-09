// Small bad-word filter for nicknames (rejected) and chat (masked). Matching ignores case,
// common look-alike digits and separators inside a word.
const WORDS = [
  'fuck', 'shit', 'bitch', 'cunt', 'dick', 'cock', 'pussy', 'asshole', 'bastard', 'slut', 'whore',
  'fag', 'faggot', 'nigger', 'nigga', 'retard', 'kike', 'spic', 'chink', 'twat', 'wanker', 'motherfucker',
];
const LEET: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', $: 's', '!': 'i' };

export function normalizeForFilter(s: string): string {
  return s.toLowerCase().replace(/[013457@$!]/g, (c) => LEET[c] ?? c).replace(/[^a-z]/g, '');
}

export function hasBadWord(s: string): boolean {
  const n = normalizeForFilter(s);
  return WORDS.some((w) => n.includes(w));
}

/** Mask bad words in chat with asterisks (word by word). */
export function maskBadWords(s: string): string {
  return s.replace(/[^\s]+/g, (word) => (hasBadWord(word) ? '*'.repeat(Math.min(word.length, 8)) : word));
}
