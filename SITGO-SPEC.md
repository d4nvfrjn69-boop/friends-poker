# SITGO-SPEC - Sit & Go (table chips only), branch sng-session
Dan, Thu Dec 10, 2026. Replaces the entry/escrow/prize version (kept unchanged in `superseded/escrow-era-tests-b34c69b/SITGO-SPEC.md.b34c69b`). Every named rule has a test in `tests/unit/sitgo.test.ts`, `tests/unit/sitgo-r2.test.ts`, `tests/unit/sitgo-session.test.ts` (S = server/unit) or the e2e `tests/e2e/sitgo.spec.ts`, `tests/e2e/sitgo-ends.spec.ts` (E).

## Decision (Woody, Dec 10, relayed by Gork): option (c), table chips only
A Sit & Go never uses daily chips. Entering, playing, winning, losing, the idle cancel, the overtime cap, a failed finish and crash recovery NEVER debit or credit a daily (PLAY) balance or any persistent balance. Everyone gets the same fixed stack of table (SESSION) chips when they sit down; the table chips exist only at that table and go back to the table's issuer when it ends. The result is a list of places. There is no entry fee, no prize pool, no payout table, no escrow account, no "prize" or "chips won" figure anywhere.
Why this is the simplest correct design: the chip-dumping risk (several accounts fill a Sit & Go and lose on purpose to one) existed only because daily chips were staked. With nothing staked and nothing paid, that risk and the whole escrow/refund/cap-clipping machinery (kinds sngEntry, sngRefund, sngPrize, sngClip, accounts `escrow:sng:*`, `issuer:prize`, `issuer:sngclip`) are gone, and so is every way a Sit & Go could change a persistent balance. The only ledger rows a Sit & Go writes are SESSION ones: the stack grant (table issuer -> seat), the hand settlements, and the reset (seat -> table issuer). They net to zero inside each table.

## Fixed numbers (shared/sitgo.ts)
- Seats: 2 to 6, set by the host at creation (the only setting). Stack: 3,000 table chips. Turn timer 30 s.
- Blind levels (small/big): 25/50, 50/100, 100/200, 150/300, 200/400, 300/600, 400/800, 600/1200, 800/1600, 1000/2000; the last level repeats. Level length 240 s (4 min), server config only (`POKER_SNG_LEVEL_MS`, `GameOptions.sngLevelMs`), never from a client.
- No entry options, no prize or payout table (removed from shared/sitgo.ts; a test checks they do not exist).

## Rules
Chips
- SNG-E1 Sitting down: one balanced SESSION tx (table issuer -> seat, kind `roomChips`). No PLAY ledger row, no wallet check: a player with 0 daily chips can sit. `createSitGo` takes only name and seats; an `entry` field (or any other extra field) is refused as badRequest.
- SNG-E2 Stack: equal SESSION stack from the table's issuer; PLAY and SESSION never mix (audit ok, each currency sums 0). No escrow account exists.
- SNG-E3 No payout: nothing is paid when it ends. The finish only records the places and resets the table chips (seat -> issuer, kind `roomReset`).
- SNG-E4 Table chips are confined to their table session: every SESSION account in a ledger transaction must belong to the same table and session, otherwise the wallet refuses it (`crossTable`). A Sit & Go seat cannot be paid into a cash-table seat, a daily wallet, a daily issuer, another session or another player. Daily chips cannot be reached because the one-currency rule refuses any PLAY/SESSION mix.
- SNG-E5 No transfer loophole: no ledger transaction touches two players' accounts outside a hand settlement; forged client messages cannot start, finish, pay or repeat anything; one active Sit & Go per player. The Sit & Go section of game.ts may call only `grantRoomChips`, `resetRoomChips` and the read-only `balance` (a test checks the list).
- SNG-E6 Leaving and closing: standing up before the start, the host cancelling before the start, the idle rule (SNG-F8) and a server restart before the finish only free the seats and reset the table chips. Nothing is returned because nothing was taken. A restart closes an unfinished Sit & Go as cancelled (table chips are not saved); a finished one is left as it is.
- SNG-E7 No item, badge, emote or frame is ever granted by a Sit & Go.
- SNG-E8 Stats have no chip total (the old "Sit & Go prize chips" figure is gone; a test checks the stats object has only handsPlayed, handsWon, winRate and bestHand, and stats.ts never reads the ledger).
- SNG-E9 Older databases: an escrow account (`escrow:sng:*`) left by an earlier build is never touched. On start it is only logged ("old escrow account left untouched"). Nothing is credited from it.
Format
- SNG-F1 Private: host-created, invite-only like private rooms, never listed (no list message, non-members refused).
- SNG-F2 Starts exactly when every seat is full (2-6), not before; no early start, no pause by anyone.
- SNG-F3 Blinds: server timer, fixed level table above, new blinds apply from the next hand; clients cannot change settings, and the level clock keeps running while a player is away.
- SNG-F4 Elimination at 0 chips after a hand; places count down from the number of players left; several busts in one hand: bigger stack at the start of that hand finishes higher, tie -> lower seat number higher. The finishing order is saved with the tournament.
- SNG-F5 Finish: when one player is left they are 1st, the places are saved, the table chips are reset, no more hands. Saving the finished state, the reset and clearing the seats are ONE database transaction. Paul's hardening stays (it now guards the result, not a payout): the result must be sound or nothing is saved: finishers and entrants must be the same set (a place for anyone who is not an entrant fails closed), places exactly 1..N, no duplicates. If the transaction fails, the tournament is PAUSED: dealing stops, every entrant gets the `sngPaused` notice, it is logged, and the saved state stays `running`, so the next server start closes it as cancelled (SNG-E6). No daily chip is involved at any point.
- SNG-F6 (retired with the prize table).
- SNG-F7 No re-entry: `rebuy` is refused, sitting down after the start is refused, standing up after the start is refused. A busted player sees "You finished Nth" (never rebuy/buy wording).
- SNG-F8 Idle end: if `SNG_IDLE_HANDS` = 10 hands in a row finish without any seated player acting themselves (every seated player offline, timed out or auto-folded), the Sit & Go is cancelled after that hand, table chips reset, seats cleared, all in one transaction (a failure there also pauses it). One action by any player resets the count.
- SNG-F9 Overtime cap: when the last level (1,000/2,000) starts, the server sets an end time `SNG_OVERTIME_LEVELS` = 2 level lengths later. The hand in progress at that time is the last one. The players still in are placed by table-chip count after that hand (more chips higher; equal chips: lower seat number higher); the game is `finished`, `endReason: timeCap`.
Fairness and security
- SNG-X1 Same shuffle and commit-reveal as cash tables (same `deckFor`, commit shown before the hand, seed revealed after; the hand record verifies with `verifyHand`).
- SNG-X2 The deck and hole cards are never sent to a device: no `deck` key in any view; opponents' hole cards only at showdown/face-up all-in. The Sit & Go view carries names and places only.
- SNG-X3 A disconnected player's turn times out and folds (check if free) and the player stays dealt in (never auto-sitting-out); blinds keep taking chips and the level clock keeps running. Turn deadline of an away player: the earlier of the normal 30 s deadline and (end of the reconnect grace + 1.2 s), re-checked when the player disconnects during their own turn.
- SNG-X4 A reconnecting device (new socket, `hello` + `openTable`) gets a fresh full table copy with the Sit & Go state.
Wording
- SNG-W1 All strings live in shared/strings.ts only; no "$", buy, rebuy wording, JACKPOT, BIG WIN, VIP, rank, profit, winnings, slot effects, and no prize, entry fee, escrow or refund wording in the Sit & Go strings (a test checks it). The lobby note, the waiting bar and the result say "table chips only" and that daily chips are not used.
UI
- SNG-U1 Lobby panel to create a Sit & Go (name, players 2-6); the table shows the stack and the table-chips note while waiting, then the level, blinds, time to the next level and players left, and a finish screen with the final places only. Layout clean at 1194x834 and 390x844 (e2e layout checks), shots in the release docs.
- SNG-U2 Fast-blinds test mode: server config only (`POKER_SNG_LEVEL_MS`), off by default (240000 ms); not present in any client message.
Checks: unit, tsc, audit, e2e plays a full Sit & Go to a finish and checks every daily wallet is unchanged, e2e loop of 12.

## Chip dumping (the old known residual risk)
Gone by design. The old version staked daily chips (entry) and paid them back as prizes, so several accounts could funnel chips into one. Now no Sit & Go can change any daily balance, so there is nothing to funnel. Cash tables are unchanged (they also use table chips only).

## Awards: cosmetic profile badges (Woody via Gork, Dec 10: "Trophy, badge or something")
- SNG-A1 Who: 1st place gets a trophy (`trophy1`), 2nd a badge (`badge2`, needs 3+ players), 3rd a badge (`badge3`, needs 4+ players). Last place never gets one (so a 2-player Sit & Go gives only the trophy). Only a finished Sit & Go (last player or overtime cap) gives awards; a cancelled one gives none. `awardFor()` in shared/sitgo.ts.
- SNG-A2 Cosmetic only: no chips, no value, no game edge, can't be bought, sold, traded or gifted. Recording one writes no ledger row and moves no chip (test: whole-ledger snapshot unchanged). The `awards` table (player, table, session, award, time) has no amount column.
- SNG-A3 Atomic and once: awards are written in the same transaction as the finish (sngSettleState), so a failed finish records none; one per player per Sit & Go (primary key table + session + player, INSERT OR IGNORE), so a repeated finish adds nothing.
- SNG-A4 Persisted per player in the database; `me.awards` gives the counts; they survive a restart (test).
- SNG-A5 Shown on the player's profile (the lobby card under the name and daily chips: "Profile badges" with a count per kind, hidden until the first one) and on the places-only result screen (your new badge plus a small badge next to places 1-3). The view adds only `award` per place; still no chip amounts.
- SNG-A6 Words: "profile badges", never chips; all strings in shared/strings.ts (`S.sng.awards*`, `awardName`, `youEarned`).
- SNG-A7 Art: Yuri's self-made award art (design/art/awards/), used ONLY as swappable placeholders (Woody has not okayed it): client/public/art/placeholder/award_*.webp, looked up by key in the art manifest (`AWARD_ART` in shared/sitgo.ts). Swap = drop a final/ or placeholder file with the same key; no code change. `_src/` (scripts, the Fredoka .ttf) never ships; tools/check-pack.mjs bans `_src/` and font files. Fredoka is OFL 1.1 (THIRD-PARTY.md).

## Terms note (PROPOSED, Dec 10 afternoon)
Woody's approved termsBody[0] said "Chips move between players only through play at a table, including Sit & Go prizes, which are paid in chips." With option (c) and the awards, that clause is replaced (PROPOSED: Paul checks it, then the lawyer) by: "Chips move between players only through play at a table. Sit & Go winners may receive cosmetic trophies or badges, which have no chip, cash or other value." Every other word of Woody's approved text is unchanged (a unit test checks that swapping the sentence back gives the approved text exactly). On LAWYER-REVIEW.md item 1.
Also PROPOSED (Gork's decision): termsBody[3] last sentence changed from "Cosmetics are never given as rewards for winning hands, pots or tournaments." to "Cosmetics are never sold or given as rewards for winning hands or pots. The only awards are the cosmetic Sit & Go trophies and badges, which have no value." (LAWYER-REVIEW.md item 1; unit test in sitgo-r2.test.ts).
