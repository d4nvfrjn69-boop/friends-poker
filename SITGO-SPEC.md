# SITGO-SPEC - Sit & Go (play chips only), branch sitgo-wip
Dan, Wed Dec 9, 2026. Short spec; every named rule has a test in `tests/unit/sitgo.test.ts` (S = server/unit) or the e2e `tests/e2e/sitgo.spec.ts` (E). Tests were written first and failed before the code.

## Entry model chosen (PLAN/CHECKLIST)
CHECKLIST line "Chip stacking" (CAP-2: "Sit & Go payout ... capped server-side; ledger logs the clipped amount"; ROOM-1..5: table stacks are session chips) and the existing `Wallet.payPrize` / `sngPrize` ledger kind / Stats "Chips won (Sit & Go)" all point to the same model, so that is the one used:
- The entry fee is paid in daily play chips (PLAY currency) from the player's wallet into a per-tournament PLAY escrow account, in one balanced ledger transaction.
- The playing stack at the table is tournament session chips (SESSION currency, one issuer per room, same stack for everybody). They are never converted to or from daily chips (ROOM-3). The prize depends only on the finishing place, never on how many chips a player holds.
- Prizes are paid in daily play chips (PLAY) from that escrow, by finishing place, clipped at the 100,000 cap (ECONOMY.maxChipBalance, the only place the number lives).
PLAN's core rule says chips are never "won as prizes" as money; the later CHECKLIST (Woody, Dec 8 7:40 PM) explicitly lists Sit & Go with play-chip prizes and CAP-2, so prizes are play chips only (never cash value, never cosmetics).

## Fixed numbers (shared/sitgo.ts)
- Seats: 2 to 6, set by the host at creation. Entry options: 250, 500, 1000, 2000 chips (default 500). Stack: 3,000 tournament chips. Turn timer 30 s.
- Blind levels (small/big): 25/50, 50/100, 100/200, 150/300, 200/400, 300/600, 400/800, 600/1200, 800/1600, 1000/2000; the last level repeats. Level length 240 s (4 min), server config only (`POKER_SNG_LEVEL_MS`, `GameOptions.sngLevelMs`), never from a client.
- Payout (share of the pool = entry x players, 0% rake): 2-3 players: 1st 100%. 4-5 players: 1st 65%, 2nd 35%. 6 players: 1st 50%, 2nd 30%, 3rd 20%. Each share is rounded down; the remainder goes to 1st, so the shares add up to the pool exactly.

## Rules
Economy
- SNG-E1 Entry: one balanced PLAY ledger tx (wallet -> escrow, kind `sngEntry`), refused with notEnoughChips and no change if the wallet is short; only the fixed entry options exist.
- SNG-E2 Stack: equal SESSION stack from the tournament issuer; PLAY and SESSION never mix (audit ok, currency sums 0).
- SNG-E3 Prize: paid only from the tournament escrow (kind `sngPrize`), by the fixed table; paid + clipped = pool; escrow ends at 0; production code never mints through `payPrize`.
- SNG-E4 Cap: a prize that would pass 100,000 is clipped, the clipped part is logged in the ledger reason and moved to a system sink (kind `sngClip`), never to another player.
- SNG-E5 No transfer loophole: no ledger transaction touches two players' wallets; a payout runs once (a second run is refused); forged client messages cannot start, change or repeat a payout; losers get nothing; one active Sit & Go per player.
- SNG-E6 Refund: leaving a seat before the start, the host cancelling before the start, or a server restart before the finish returns each entry in full from the escrow (kind `sngRefund`).
- SNG-E7 Prizes are chips only: no item, badge, emote or frame is ever granted by a Sit & Go.
Format
- SNG-F1 Private: host-created, invite-only like private rooms, never listed (no list message, non-members refused).
- SNG-F2 Starts exactly when every seat is full (2-6), not before; no early start, no pause by anyone.
- SNG-F3 Blinds: server timer, fixed level table above, new blinds apply from the next hand; clients cannot change settings, and the level clock keeps running while a player is away.
- SNG-F4 Elimination at 0 chips after a hand; places count down from the number of players left; several busts in one hand: bigger stack at the start of that hand finishes higher, tie -> lower seat number higher. The finishing order is saved with the tournament.
- SNG-F5 Finish: when one player is left they are 1st, prizes are paid, session chips are reset, no more hands.
- SNG-F6 Payout table is the fixed table above (pure function, tested for every player count).
- SNG-F7 No re-entry: `rebuy` is refused, sitting down after the start is refused, standing up after the start is refused. A busted player sees "You finished Nth" (never rebuy/buy wording).
Fairness and security
- SNG-X1 Same shuffle and commit-reveal as cash tables (same `deckFor`, commit shown before the hand, seed revealed after; the hand record verifies with `verifyHand`).
- SNG-X2 The deck and hole cards are never sent to a device: no `deck` key in any view; opponents' hole cards only at showdown/face-up all-in.
- SNG-X3 A disconnected player's turn times out and folds (check if free) and the player stays dealt in (never auto-sitting-out); blinds keep taking chips and the level clock keeps running.
- SNG-X4 A reconnecting device (new socket, `hello` + `openTable`) gets a fresh full table copy with the Sit & Go state.
Wording
- SNG-W1 All new strings live in shared/strings.ts only; no "$", buy, rebuy wording, JACKPOT, BIG WIN, VIP, rank, profit, winnings, slot effects. "Entry: N chips" wording. The UI shows no cosmetic prize.
UI
- SNG-U1 Lobby panel to create a Sit & Go (name, players 2-6, entry); the table shows the level, blinds, time to the next level, players left, and a finish screen with the final places and prizes. Layout clean at 1194x834 and 390x844 (e2e layout checks), new shots.
- SNG-U2 Fast-blinds test mode: server config only (`POKER_SNG_LEVEL_MS`), off by default (240000 ms); not present in any client message.
Checks: unit, tsc, audit, e2e plays a full Sit & Go to a finish, e2e loop of 12+.

## Known residual risk (stated, not hidden)
Because the entry comes from daily chips and the prize goes back to daily chips (CAP-2), a person with two accounts could lose on purpose in a Sit & Go to move up to one entry's worth of chips between their own accounts. That is the same "chip dumping" any poker game has; it is bounded to one entry (max 2,000 chips) per tournament and one active Sit & Go per player, signups are limited per network, the 100,000 cap still applies, and the existing host review flags (same network) cover the table. A stricter alternative is session-chip-only Sit & Gos (no prizes in daily chips); that needs Woody's decision.
