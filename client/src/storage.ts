// Browser storage keys and a safe localStorage wrapper (storage can throw in private mode).
// Moved unchanged from store.ts in the cleanup round.
export const TOKEN_KEY = 'fp.session';
export const AGE_KEY = "fp.age18"; // value is only the string "yes" (one tap)
export const MUTE_KEY = 'fp.muted';

export const ls = {
  get: (k: string) => {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set: (k: string, v: string) => {
    try {
      localStorage.setItem(k, v);
    } catch {}
  },
  del: (k: string) => {
    try {
      localStorage.removeItem(k);
    } catch {}
  },
};
