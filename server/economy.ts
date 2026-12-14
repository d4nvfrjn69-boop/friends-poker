// Play-chip economy (FINAL, Woody Dec 8 7:45 PM PST: "build BOTH").
//
// 1) maxChipBalance: the ONE place the 100,000 cap lives. Daily-chip balances (PLAY wallets)
//    can never go above it; every credit to a wallet goes through Wallet.creditCapped(), which
//    clips the amount and logs the clipped part in the ledger reason.
// 2) Room chips: private rooms use their own SESSION-currency chips. Each seat gets the
//    host-set starting stack from the room-session issuer. They never touch daily balances,
//    can't be carried out, gifted or converted, and are reset when the player leaves, the host
//    ends the session, or the server restarts (a new session number starts).
export const ECONOMY = Object.freeze({
  maxChipBalance: 100_000,
  roomChips: 'session' as const,
});
